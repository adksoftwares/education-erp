-- Transactional account provisioning/transfer RPCs, strict actor attribution in audit logs,
-- and academic/financial retention enforcement before permanent account deletion.

-- 1. Support service-role transactional actor attribution inside capture_audit_log triggers.
create or replace function private.capture_audit_log()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  row_data jsonb;
  branch_value uuid;
  record_value text;
  actor_id uuid;
begin
  if TG_OP = 'DELETE' then
    row_data := to_jsonb(OLD);
  else
    row_data := to_jsonb(NEW);
  end if;

  actor_id := coalesce(
    (select auth.uid()),
    nullif(current_setting('app.actor_user_id', true), '')::uuid
  );
  branch_value := nullif(row_data->>'branch_id', '')::uuid;
  record_value := coalesce(row_data->>'id', row_data->>'student_id', row_data->>'user_id');

  insert into public.audit_logs(actor_user_id, branch_id, action, table_name, record_id, old_data, new_data)
  values (
    actor_id,
    branch_value,
    TG_OP,
    TG_TABLE_NAME,
    record_value,
    case when TG_OP in ('UPDATE', 'DELETE') then to_jsonb(OLD) else null end,
    case when TG_OP in ('INSERT', 'UPDATE') then to_jsonb(NEW) else null end
  );

  if TG_OP = 'DELETE' then return OLD; end if;
  return NEW;
end;
$$;

revoke all on function private.capture_audit_log() from public;

-- 2. Atomic account provisioning (profile + membership + audit log) called by invite-user Edge Function.
create or replace function public.admin_create_invited_profile(
  p_actor_user_id uuid,
  p_user_id uuid,
  p_full_name text,
  p_email text,
  p_branch_id uuid,
  p_role text,
  p_access_mode text default 'email_invite'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_branch public.branches%rowtype;
begin
  if p_role not in ('branch_manager', 'accountant', 'teacher', 'student', 'parent') then
    raise exception 'Invalid institution role requested';
  end if;

  select * into v_branch
  from public.branches
  where id = p_branch_id and is_active = true;
  if not found then
    raise exception 'Selected institution was not found or is inactive';
  end if;

  if p_role = 'accountant' and v_branch.code <> 'GSIS' then
    raise exception 'Accountant accounts are restricted to Good Shepherd International School';
  end if;

  perform set_config('app.actor_user_id', p_actor_user_id::text, true);

  insert into public.profiles (id, full_name, email, system_role, is_active)
  values (p_user_id, trim(p_full_name), lower(trim(p_email)), 'user', true)
  on conflict (id) do update
  set full_name = excluded.full_name,
      email = excluded.email,
      is_active = true;

  insert into public.branch_memberships (user_id, branch_id, role, is_active)
  values (p_user_id, p_branch_id, p_role, true)
  on conflict (user_id, branch_id, role) do update
  set is_active = true;

  insert into public.audit_logs (actor_user_id, branch_id, action, table_name, record_id, new_data)
  values (
    p_actor_user_id,
    p_branch_id,
    'INSERT',
    'profiles',
    p_user_id::text,
    jsonb_build_object(
      'email', lower(trim(p_email)),
      'full_name', trim(p_full_name),
      'role', p_role,
      'branch_id', p_branch_id,
      'access_mode', coalesce(p_access_mode, 'email_invite')
    )
  );

  return jsonb_build_object(
    'user_id', p_user_id,
    'branch_id', p_branch_id,
    'role', p_role
  );
end;
$$;

revoke all on function public.admin_create_invited_profile(uuid, uuid, text, text, uuid, text, text) from public, anon, authenticated;
grant execute on function public.admin_create_invited_profile(uuid, uuid, text, text, uuid, text, text) to service_role;

-- 3. Transactional profile update & institution transfer across profiles, branch_memberships,
--    linked teacher/student records, notification, and audit log.
create or replace function public.admin_transfer_or_update_account(
  p_actor_user_id uuid,
  p_target_user_id uuid,
  p_membership_id uuid,
  p_from_branch_id uuid,
  p_to_branch_id uuid,
  p_full_name text,
  p_email text,
  p_old_email text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile public.profiles%rowtype;
  v_membership public.branch_memberships%rowtype;
  v_dest public.branches%rowtype;
  v_teacher_id uuid;
  v_student_id uuid;
  v_email text := lower(trim(p_email));
  v_old_email text := lower(trim(coalesce(p_old_email, '')));
  v_email_changed boolean;
begin
  perform set_config('app.actor_user_id', p_actor_user_id::text, true);

  select * into v_profile
  from public.profiles
  where id = p_target_user_id
  for update;
  if not found or v_profile.system_role = 'director' then
    raise exception 'Target account was not found or cannot be modified';
  end if;

  select * into v_membership
  from public.branch_memberships
  where id = p_membership_id
    and user_id = p_target_user_id
    and branch_id = p_from_branch_id
  for update;
  if not found then
    raise exception 'Target institution membership was not found';
  end if;

  select * into v_dest
  from public.branches
  where id = p_to_branch_id and is_active = true;
  if not found then
    raise exception 'Destination institution was not found or is inactive';
  end if;

  v_email_changed := v_email <> v_old_email;

  if p_to_branch_id <> p_from_branch_id then
    if v_membership.role = 'accountant' and v_dest.code <> 'GSIS' then
      raise exception 'Accountant access is restricted to Good Shepherd International School';
    end if;

    if exists (
      select 1 from public.branch_memberships m2
      where m2.user_id = p_target_user_id
        and m2.branch_id = p_to_branch_id
        and m2.role = v_membership.role
        and m2.id <> v_membership.id
    ) then
      raise exception 'This user already holds the same role in the destination institution';
    end if;

    if v_membership.role = 'teacher' then
      select id into v_teacher_id
      from public.teachers
      where user_id = p_target_user_id and branch_id = p_from_branch_id
      for update;

      if v_teacher_id is not null then
        if exists (select 1 from public.teacher_assignments where teacher_id = v_teacher_id and branch_id = p_from_branch_id)
           or exists (select 1 from public.teacher_class_records where teacher_id = v_teacher_id and branch_id = p_from_branch_id)
           or exists (select 1 from public.salary_statements where teacher_id = v_teacher_id and branch_id = p_from_branch_id)
           or exists (select 1 from public.course_modules where teacher_id = v_teacher_id and branch_id = p_from_branch_id)
           or exists (select 1 from public.timetable_entries where teacher_id = v_teacher_id and branch_id = p_from_branch_id)
           or exists (select 1 from public.teacher_class_rates where teacher_id = v_teacher_id and branch_id = p_from_branch_id) then
          raise exception 'TRANSFER_CONFLICT: Teacher has existing classes, timetable entries, course modules or payroll records in the current institution. Deactivate access here and add a record in the new institution instead.';
        end if;

        update public.teachers
        set branch_id = p_to_branch_id
        where id = v_teacher_id;
      end if;
    elsif v_membership.role = 'student' then
      select id into v_student_id
      from public.students
      where linked_user_id = p_target_user_id and branch_id = p_from_branch_id
      for update;

      if v_student_id is not null then
        if exists (select 1 from public.class_enrolments where student_id = v_student_id)
           or exists (select 1 from public.attendance_records where student_id = v_student_id)
           or exists (select 1 from public.examination_marks where student_id = v_student_id)
           or exists (select 1 from public.student_fee_accounts where student_id = v_student_id)
           or exists (select 1 from public.payments where student_id = v_student_id) then
          raise exception 'TRANSFER_CONFLICT: Student has existing enrolments, attendance, examination marks or fee records in the current institution and cannot be moved directly.';
        end if;

        update public.students
        set branch_id = p_to_branch_id
        where id = v_student_id;
      end if;
    end if;

    update public.branch_memberships
    set branch_id = p_to_branch_id
    where id = v_membership.id;
  end if;

  update public.profiles
  set full_name = trim(p_full_name),
      email = v_email
  where id = p_target_user_id;

  if v_email_changed then
    insert into public.notifications (branch_id, recipient_user_id, title, body)
    values (
      p_to_branch_id,
      p_target_user_id,
      'Account email updated by administrator',
      format(
        'Your sign-in email was changed from %s to %s. If you did not expect this change, contact the Director immediately.',
        coalesce(nullif(v_old_email, ''), '(none)'),
        v_email
      )
    );
  end if;

  insert into public.audit_logs (actor_user_id, branch_id, action, table_name, record_id, old_data, new_data)
  values (
    p_actor_user_id,
    p_to_branch_id,
    'UPDATE',
    'profiles',
    p_target_user_id::text,
    jsonb_build_object(
      'full_name', v_profile.full_name,
      'email', v_profile.email,
      'branch_id', p_from_branch_id
    ),
    jsonb_build_object(
      'full_name', trim(p_full_name),
      'email', v_email,
      'branch_id', p_to_branch_id,
      'email_changed', v_email_changed
    )
  );

  return jsonb_build_object(
    'updated', true,
    'user_id', p_target_user_id,
    'branch_id', p_to_branch_id,
    'email_changed', v_email_changed
  );
end;
$$;

revoke all on function public.admin_transfer_or_update_account(uuid, uuid, uuid, uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.admin_transfer_or_update_account(uuid, uuid, uuid, uuid, uuid, text, text, text) to service_role;

-- 4. Retention check & transactional pre-deletion audit log before deleting an unused Auth user.
create or replace function public.admin_prepare_account_deletion(
  p_actor_user_id uuid,
  p_target_user_id uuid,
  p_branch_id uuid,
  p_role text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile public.profiles%rowtype;
begin
  perform set_config('app.actor_user_id', p_actor_user_id::text, true);

  select * into v_profile
  from public.profiles
  where id = p_target_user_id
  for update;

  if not found or v_profile.system_role = 'director' then
    raise exception 'Target account was not found or cannot be deleted';
  end if;

  -- Enforce financial, academic, and audit retention before permitting hard deletion.
  if exists (select 1 from public.students where linked_user_id = p_target_user_id)
     or exists (select 1 from public.parent_student_links where parent_user_id = p_target_user_id)
     or exists (
       select 1 from public.teachers t
       where t.user_id = p_target_user_id
         and (
           exists (select 1 from public.teacher_assignments where teacher_id = t.id)
           or exists (select 1 from public.teacher_class_records where teacher_id = t.id)
           or exists (select 1 from public.salary_statements where teacher_id = t.id)
           or exists (select 1 from public.course_modules where teacher_id = t.id)
           or exists (select 1 from public.timetable_entries where teacher_id = t.id)
           or exists (select 1 from public.teacher_class_rates where teacher_id = t.id)
         )
     )
     or exists (select 1 from public.payments where recorded_by = p_target_user_id)
     or exists (select 1 from public.attendance_records where marked_by = p_target_user_id)
     or exists (select 1 from public.attendance_correction_requests where requested_by = p_target_user_id or reviewed_by = p_target_user_id)
     or exists (select 1 from public.examination_marks where entered_by = p_target_user_id)
     or exists (select 1 from public.teacher_class_records where approved_by = p_target_user_id)
     or exists (select 1 from public.salary_statements where reviewed_by = p_target_user_id or authorized_by = p_target_user_id)
     or exists (select 1 from public.approval_requests where requested_by = p_target_user_id or reviewed_by = p_target_user_id)
     or exists (select 1 from public.course_modules where created_by = p_target_user_id)
     or exists (select 1 from public.students where created_by = p_target_user_id)
     or exists (select 1 from public.examinations where created_by = p_target_user_id)
     or exists (select 1 from public.fee_structures where created_by = p_target_user_id)
     or exists (select 1 from public.timetable_entries where created_by = p_target_user_id)
     or exists (select 1 from public.teacher_assignments where assigned_by = p_target_user_id)
     or exists (select 1 from public.audit_logs where actor_user_id = p_target_user_id) then
    raise exception 'RETENTION_CONFLICT: Account has retained academic, financial or audit records and cannot be permanently deleted. Deactivate access instead.';
  end if;

  insert into public.audit_logs (actor_user_id, branch_id, action, table_name, record_id, old_data)
  values (
    p_actor_user_id,
    p_branch_id,
    'DELETE',
    'profiles',
    p_target_user_id::text,
    jsonb_build_object(
      'full_name', v_profile.full_name,
      'email', v_profile.email,
      'role', p_role,
      'branch_id', p_branch_id
    )
  );

  return jsonb_build_object('allowed', true, 'user_id', p_target_user_id);
end;
$$;

revoke all on function public.admin_prepare_account_deletion(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.admin_prepare_account_deletion(uuid, uuid, uuid, text) to service_role;
