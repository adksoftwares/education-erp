-- Break mutual RLS recursion between teachers and teacher_class_assignments / dependent policies.
create or replace function private.is_own_teacher_record(p_teacher_id uuid, p_branch_id uuid default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.teachers t
    where t.id = p_teacher_id
      and (p_branch_id is null or t.branch_id = p_branch_id)
      and t.user_id = (select auth.uid())
  );
$$;

create or replace function private.is_active_own_teacher(p_teacher_id uuid, p_branch_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.teachers t
    join public.branch_memberships m on m.user_id = t.user_id and m.branch_id = t.branch_id
    join public.profiles p on p.id = t.user_id
    where t.id = p_teacher_id
      and t.branch_id = p_branch_id
      and t.user_id = (select auth.uid())
      and t.employment_status = 'active'
      and m.role = 'teacher'
      and m.is_active
      and p.is_active
  );
$$;

revoke all on function private.is_own_teacher_record(uuid, uuid) from public;
revoke all on function private.is_active_own_teacher(uuid, uuid) from public;
grant execute on function private.is_own_teacher_record(uuid, uuid) to authenticated;
grant execute on function private.is_active_own_teacher(uuid, uuid) to authenticated;

drop policy if exists "branch staff view teacher assignments" on public.teacher_class_assignments;
create policy "branch staff view teacher assignments" on public.teacher_class_assignments
for select to authenticated using (
  private.has_branch_role(branch_id, array['branch_manager','accountant']::text[])
  or private.is_own_teacher_record(teacher_id)
);

drop policy if exists "teachers manage their own weekly availability" on public.teacher_availability_slots;
create policy "teachers manage their own weekly availability"
on public.teacher_availability_slots for all to authenticated
using (private.is_active_own_teacher(teacher_id, branch_id))
with check (private.is_active_own_teacher(teacher_id, branch_id));

drop policy if exists "own teacher and enrolled learner timetable visibility" on public.timetable_entries;
create policy "own teacher and enrolled learner timetable visibility"
on public.timetable_entries for select to authenticated using (
  private.can_manage_students(branch_id)
  or private.is_active_own_teacher(teacher_id, branch_id)
  or private.is_assigned_teacher(branch_id, class_id)
  or (status = 'published' and private.is_enrolled_student(class_id))
);

drop policy if exists "teachers view own rates and managers view branch rates" on public.teacher_class_rates;
create policy "teachers view own rates and managers view branch rates" on public.teacher_class_rates
for select to authenticated using (
  private.can_manage_students(branch_id)
  or private.is_own_teacher_record(teacher_id)
);

drop policy if exists "managers and teachers view class records" on public.teacher_class_records;
create policy "managers and teachers view class records" on public.teacher_class_records
for select to authenticated using (
  private.can_manage_students(branch_id)
  or (private.is_assigned_teacher(branch_id, class_id) and private.is_own_teacher_record(teacher_id))
);

drop policy if exists "teachers managers and director edit course modules" on public.course_modules;
create policy "teachers managers and director edit course modules"
on public.course_modules for update to authenticated
using (
  private.has_branch_role(branch_id, array['branch_manager']::text[])
  or (private.is_own_teacher_record(teacher_id, branch_id) and private.has_branch_role(branch_id, array['teacher']::text[]))
)
with check (
  private.has_branch_role(branch_id, array['branch_manager']::text[])
  or (private.is_own_teacher_record(teacher_id, branch_id) and private.has_branch_role(branch_id, array['teacher']::text[]))
);
