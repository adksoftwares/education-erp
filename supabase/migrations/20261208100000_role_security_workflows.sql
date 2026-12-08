-- Education ERP hardening: class-scoped access, linked family accounts, branch integrity.
create table if not exists public.teacher_class_assignments (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id) on delete cascade,
  teacher_id uuid not null references public.teachers(id) on delete cascade,
  class_id uuid not null references public.classes(id) on delete cascade,
  subject text,
  is_active boolean not null default true,
  assigned_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  unique (teacher_id, class_id, subject)
);
create index if not exists teacher_assignments_user_idx on public.teacher_class_assignments(teacher_id,class_id) where is_active;
alter table public.teacher_class_assignments enable row level security;
revoke all on public.teacher_class_assignments from anon, authenticated;
grant select, insert, update, delete on public.teacher_class_assignments to authenticated;

create or replace function private.is_assigned_teacher(p_branch_id uuid, p_class_id uuid default null)
returns boolean language sql stable security definer set search_path = ''
as $$
 select exists (
   select 1 from public.teachers t
   join public.teacher_class_assignments a on a.teacher_id=t.id
   join public.branch_memberships m on m.user_id=t.user_id and m.branch_id=t.branch_id
   join public.profiles p on p.id=t.user_id
   where t.user_id=(select auth.uid()) and t.branch_id=p_branch_id
     and t.employment_status='active' and a.is_active and m.is_active and p.is_active
     and (p_class_id is null or a.class_id=p_class_id)
 );
$$;

create or replace function private.is_linked_student(p_student_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
 select exists (select 1 from public.students s
   where s.id=p_student_id and (
     s.linked_user_id=(select auth.uid())
     or exists(select 1 from public.parent_student_links l
       where l.student_id=s.id and l.parent_user_id=(select auth.uid()) and l.is_verified)
   ));
$$;

create or replace function private.is_enrolled_student(p_class_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
 select exists(select 1 from public.class_enrolments ce
   join public.students s on s.id=ce.student_id
   where ce.class_id=p_class_id and private.is_linked_student(s.id)
     and (ce.ended_at is null or ce.ended_at>=current_date));
$$;

revoke all on function private.is_assigned_teacher(uuid,uuid) from public;
revoke all on function private.is_linked_student(uuid) from public;
revoke all on function private.is_enrolled_student(uuid) from public;
grant execute on function private.is_assigned_teacher(uuid,uuid) to authenticated;
grant execute on function private.is_linked_student(uuid) to authenticated;
grant execute on function private.is_enrolled_student(uuid) to authenticated;

-- Managers may see account directory entries only inside their own institution.
drop policy if exists "users read own profile or director reads all" on public.profiles;
create policy "profiles visible to self director or branch managers" on public.profiles
for select to authenticated using (
 id=(select auth.uid()) or private.is_director()
 or exists(select 1 from public.branch_memberships mine
   join public.branch_memberships theirs on theirs.branch_id=mine.branch_id
   where mine.user_id=(select auth.uid()) and mine.is_active
     and mine.role='branch_manager' and theirs.user_id=profiles.id and theirs.is_active)
);

drop policy if exists "memberships visible to self or director" on public.branch_memberships;
create policy "memberships visible to self director or branch manager" on public.branch_memberships
for select to authenticated using (
 user_id=(select auth.uid()) or private.is_director()
 or exists(select 1 from public.branch_memberships mine
   where mine.user_id=(select auth.uid()) and mine.branch_id=branch_memberships.branch_id
     and mine.role='branch_manager' and mine.is_active)
);

drop policy if exists "students visible within branch or linked parent/student" on public.students;
create policy "students visible to authorized class staff or linked family" on public.students
for select to authenticated using (
 private.has_branch_role(branch_id,array['branch_manager','accountant']::text[])
 or exists(select 1 from public.class_enrolments ce
   where ce.student_id=students.id and private.is_assigned_teacher(branch_id,ce.class_id))
 or private.is_linked_student(id)
);

drop policy if exists "parents read their verified child links" on public.parent_student_links;
create policy "family and branch managers view parent links" on public.parent_student_links
for select to authenticated using (
 parent_user_id=(select auth.uid()) or private.is_director()
 or exists(select 1 from public.students s where s.id=student_id and private.can_manage_students(s.branch_id))
);
drop policy if exists "managers create parent links" on public.parent_student_links;
create policy "managers create parent links" on public.parent_student_links
for insert to authenticated with check (
 exists(select 1 from public.students s where s.id=student_id and private.can_manage_students(s.branch_id))
 and exists(select 1 from public.branch_memberships m where m.user_id=parent_user_id
   and m.role='parent' and m.is_active)
);
drop policy if exists "managers update parent links" on public.parent_student_links;
create policy "managers update parent links" on public.parent_student_links
for update to authenticated using (
 exists(select 1 from public.students s where s.id=student_id and private.can_manage_students(s.branch_id))
) with check (
 exists(select 1 from public.students s where s.id=student_id and private.can_manage_students(s.branch_id))
);

drop policy if exists "branch staff view teachers" on public.teachers;
create policy "teachers visible to branch managers and assigned staff" on public.teachers
for select to authenticated using (
 private.has_branch_role(branch_id,array['branch_manager','accountant']::text[])
 or user_id=(select auth.uid())
 or exists(select 1 from public.teacher_class_assignments a
   join public.class_enrolments ce on ce.class_id=a.class_id
   where a.teacher_id=teachers.id and a.is_active
     and private.is_linked_student(ce.student_id))
);

drop policy if exists "staff and enrolled families view timetable" on public.timetable_entries;
create policy "assigned teachers and enrolled families view timetable" on public.timetable_entries
for select to authenticated using (
 private.has_branch_role(branch_id,array['branch_manager']::text[])
 or private.is_assigned_teacher(branch_id,class_id)
 or (status='published' and private.is_enrolled_student(class_id))
);

drop policy if exists "authorized staff and linked families view attendance" on public.attendance_records;
create policy "assigned staff and linked families view attendance" on public.attendance_records
for select to authenticated using (
 private.has_branch_role(branch_id,array['branch_manager']::text[])
 or private.is_assigned_teacher(branch_id,class_id)
 or private.is_linked_student(student_id)
);

drop policy if exists "teachers submit attendance" on public.attendance_records;
create policy "assigned teachers submit attendance" on public.attendance_records
for insert to authenticated with check (
 marked_by=(select auth.uid())
 and (private.has_branch_role(branch_id,array['branch_manager']::text[])
   or private.is_assigned_teacher(branch_id,class_id))
 and exists(select 1 from public.students s where s.id=student_id and s.branch_id=branch_id)
 and exists(select 1 from public.classes c where c.id=class_id and c.branch_id=branch_id)
);

drop policy if exists "teachers request attendance corrections" on public.attendance_correction_requests;
create policy "assigned teachers request attendance corrections" on public.attendance_correction_requests
for insert to authenticated with check (
 requested_by=(select auth.uid())
 and exists(select 1 from public.attendance_records ar
   where ar.id=attendance_record_id and ar.branch_id=branch_id
     and (private.has_branch_role(branch_id,array['branch_manager']::text[])
       or private.is_assigned_teacher(branch_id,ar.class_id)))
);

drop policy if exists "staff and enrolled learners view examinations" on public.examinations;
create policy "staff and enrolled learners view examinations" on public.examinations
for select to authenticated using (
 private.has_branch_role(branch_id,array['branch_manager']::text[])
 or exists(select 1 from public.classes c where c.branch_id=examinations.branch_id
   and (private.is_assigned_teacher(branch_id,c.id)
     or (status='published' and private.is_enrolled_student(c.id))))
);

drop policy if exists "staff and linked families view marks" on public.examination_marks;
create policy "staff and linked families view published marks" on public.examination_marks
for select to authenticated using (
 exists(select 1 from public.examinations e where e.id=examination_id
   and (private.has_branch_role(e.branch_id,array['branch_manager']::text[])
     or private.is_assigned_teacher(e.branch_id,(
       select c.id from public.classes c where c.branch_id=e.branch_id
         and (e.division_id is null or c.division_id=e.division_id) limit 1
     ))))
 or (published_at is not null
   and exists(select 1 from public.examinations e where e.id=examination_id and e.status='published')
   and private.is_linked_student(student_id))
);

drop policy if exists "branch staff enter marks" on public.examination_marks;
create policy "assigned teachers enter marks" on public.examination_marks
for insert to authenticated with check (
 entered_by=(select auth.uid())
 and exists(select 1 from public.examinations e
   join public.students s on s.id=student_id and s.branch_id=e.branch_id
   where e.id=examination_id and
     (private.has_branch_role(e.branch_id,array['branch_manager']::text[])
       or exists(select 1 from public.classes c where c.branch_id=e.branch_id
         and (e.division_id is null or c.division_id=e.division_id)
         and private.is_assigned_teacher(e.branch_id,c.id))))
);

drop policy if exists "managers update marks" on public.examination_marks;
create policy "managers update marks" on public.examination_marks
for update to authenticated using (
 exists(select 1 from public.examinations e where e.id=examination_id and private.can_manage_students(e.branch_id))
) with check (
 exists(select 1 from public.examinations e join public.students s on s.id=student_id and s.branch_id=e.branch_id
   where e.id=examination_id and private.can_manage_students(e.branch_id))
);

-- Enforce branch consistency for core cross-table references at database level.
create or replace function private.validate_branch_links()
returns trigger language plpgsql security definer set search_path=''
as $$
declare expected_branch uuid;
begin
 if tg_table_name='class_enrolments' then
   select branch_id into expected_branch from public.classes where id=new.class_id;
   if expected_branch is null or not exists(select 1 from public.students where id=new.student_id and branch_id=expected_branch)
     then raise exception 'Class and student must belong to the same institution'; end if;
 elsif tg_table_name='timetable_entries' then
   if not exists(select 1 from public.classes c where c.id=new.class_id and c.branch_id=new.branch_id)
     or not exists(select 1 from public.teachers t where t.id=new.teacher_id and t.branch_id=new.branch_id)
     then raise exception 'Timetable class and teacher must belong to the selected institution'; end if;
 elsif tg_table_name='attendance_records' then
   if not exists(select 1 from public.classes c where c.id=new.class_id and c.branch_id=new.branch_id)
     or not exists(select 1 from public.students s where s.id=new.student_id and s.branch_id=new.branch_id)
     then raise exception 'Attendance class and student must belong to the selected institution'; end if;
 elsif tg_table_name='examination_marks' then
   if not exists(select 1 from public.examinations e join public.students s on s.id=new.student_id
     where e.id=new.examination_id and e.branch_id=s.branch_id)
     then raise exception 'Examination and student must belong to the same institution'; end if;
 elsif tg_table_name='student_fee_accounts' then
   if not exists(select 1 from public.students s where s.id=new.student_id and s.branch_id=new.branch_id)
     then raise exception 'Fee account student must belong to the selected institution'; end if;
 elsif tg_table_name='payments' then
   if not exists(select 1 from public.students s where s.id=new.student_id and s.branch_id=new.branch_id)
     or (new.fee_account_id is not null and not exists(select 1 from public.student_fee_accounts f
       where f.id=new.fee_account_id and f.student_id=new.student_id and f.branch_id=new.branch_id))
     then raise exception 'Payment student and fee account must belong to the selected institution'; end if;
 elsif tg_table_name='teacher_class_assignments' then
   if not exists(select 1 from public.teachers t join public.classes c on c.id=new.class_id
     where t.id=new.teacher_id and t.branch_id=new.branch_id and c.branch_id=new.branch_id)
     then raise exception 'Teacher and class assignment must belong to the selected institution'; end if;
 end if;
 return new;
end; $$;
revoke all on function private.validate_branch_links() from public;

drop trigger if exists validate_class_enrolment_branch on public.class_enrolments;
create trigger validate_class_enrolment_branch before insert or update on public.class_enrolments for each row execute function private.validate_branch_links();
drop trigger if exists validate_timetable_branch on public.timetable_entries;
create trigger validate_timetable_branch before insert or update on public.timetable_entries for each row execute function private.validate_branch_links();
drop trigger if exists validate_attendance_branch on public.attendance_records;
create trigger validate_attendance_branch before insert or update on public.attendance_records for each row execute function private.validate_branch_links();
drop trigger if exists validate_exam_mark_branch on public.examination_marks;
create trigger validate_exam_mark_branch before insert or update on public.examination_marks for each row execute function private.validate_branch_links();
drop trigger if exists validate_fee_account_branch on public.student_fee_accounts;
create trigger validate_fee_account_branch before insert or update on public.student_fee_accounts for each row execute function private.validate_branch_links();
drop trigger if exists validate_payment_branch on public.payments;
create trigger validate_payment_branch before insert on public.payments for each row execute function private.validate_branch_links();
drop trigger if exists validate_teacher_assignment_branch on public.teacher_class_assignments;
create trigger validate_teacher_assignment_branch before insert or update on public.teacher_class_assignments for each row execute function private.validate_branch_links();

create policy "branch staff view teacher assignments" on public.teacher_class_assignments
for select to authenticated using (
 private.has_branch_role(branch_id,array['branch_manager','accountant']::text[])
 or exists(select 1 from public.teachers t where t.id=teacher_id and t.user_id=(select auth.uid()))
);
create policy "managers maintain teacher assignments" on public.teacher_class_assignments
for all to authenticated using (private.can_manage_students(branch_id))
with check (private.can_manage_students(branch_id));

-- Fee balances are calculated per fee account; payments without an account are not silently netted.
create or replace view public.student_fee_balances
with (security_invoker=true) as
select f.id as fee_account_id, f.branch_id, f.student_id, f.description,
       f.amount_due, coalesce(sum(case when p.reversal_of is null then p.amount else -p.amount end),0)::numeric(12,2) as amount_paid,
       greatest(f.amount_due-coalesce(sum(case when p.reversal_of is null then p.amount else -p.amount end),0),0)::numeric(12,2) as balance,
       f.due_date, f.academic_period
from public.student_fee_accounts f
left join public.payments p on p.fee_account_id=f.id
group by f.id;
grant select on public.student_fee_balances to authenticated;

-- A password change completes the invitation flow across refreshes.
