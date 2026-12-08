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
   where t.user_id=(select auth.uid()) and t.branch_id=p_branch_id and m.role='teacher'
     and t.employment_status='active' and a.is_active and m.is_active and p.is_active
     and (p_class_id is null or a.class_id=p_class_id)
 );
$$;

create or replace function private.is_linked_student(p_student_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
 select exists (select 1 from public.students s
   where s.id=p_student_id
     and exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.is_active)
     and (s.linked_user_id=(select auth.uid())
       or exists(select 1 from public.parent_student_links l
         where l.student_id=s.id and l.parent_user_id=(select auth.uid()) and l.is_verified)));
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
 (parent_user_id=(select auth.uid()) and exists(select 1 from public.profiles p where p.id=parent_user_id and p.is_active)) or private.is_director()
 or exists(select 1 from public.students s where s.id=student_id and private.can_manage_students(s.branch_id))
);
drop policy if exists "managers create parent links" on public.parent_student_links;
create policy "managers create parent links" on public.parent_student_links
for insert to authenticated with check (
 exists(select 1 from public.students s where s.id=student_id and private.can_manage_students(s.branch_id))
 and exists(select 1 from public.branch_memberships m where m.user_id=parent_user_id
   and m.branch_id=(select s.branch_id from public.students s where s.id=student_id)
   and m.role='parent' and m.is_active)
);
drop policy if exists "managers update parent links" on public.parent_student_links;
revoke update on public.parent_student_links from authenticated;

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
 elsif tg_table_name='teacher_class_records' then
   if not exists(select 1 from public.teachers t join public.classes c on c.id=new.class_id
     where t.id=new.teacher_id and t.branch_id=new.branch_id and c.branch_id=new.branch_id)
     then raise exception 'Teacher class record must belong to the selected institution'; end if;
 elsif tg_table_name='teacher_class_assignments' then
   if not exists(select 1 from public.teachers t join public.classes c on c.id=new.class_id
     where t.id=new.teacher_id and t.branch_id=new.branch_id and c.branch_id=new.branch_id)
     then raise exception 'Teacher and class assignment must belong to the selected institution'; end if;
 end if;
 return new;
end; $$;
revoke all on function private.validate_branch_links() from public;

drop trigger if exists validate_student_link_branch on public.students;
create trigger validate_student_link_branch before insert or update on public.students for each row execute function private.validate_branch_links();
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
drop trigger if exists validate_teacher_class_record_branch on public.teacher_class_records;
create trigger validate_teacher_class_record_branch before insert or update on public.teacher_class_records for each row execute function private.validate_branch_links();
drop trigger if exists validate_teacher_assignment_branch on public.teacher_class_assignments;
create trigger validate_teacher_assignment_branch before insert or update on public.teacher_class_assignments for each row execute function private.validate_branch_links();
drop trigger if exists validate_course_branch on public.courses;
create trigger validate_course_branch before insert or update on public.courses for each row execute function private.validate_branch_links();
drop trigger if exists validate_teacher_profile_branch on public.teachers;
create trigger validate_teacher_profile_branch before insert or update on public.teachers for each row execute function private.validate_branch_links();

drop trigger if exists validate_class_catalogue_branch on public.classes;
create trigger validate_class_catalogue_branch before insert or update on public.classes for each row execute function private.validate_branch_links();
drop trigger if exists validate_examination_branch on public.examinations;
create trigger validate_examination_branch before insert or update on public.examinations for each row execute function private.validate_branch_links();
drop trigger if exists validate_fee_structure_branch on public.fee_structures;
create trigger validate_fee_structure_branch before insert or update on public.fee_structures for each row execute function private.validate_branch_links();
drop trigger if exists validate_teacher_rate_branch on public.teacher_class_rates;
create trigger validate_teacher_rate_branch before insert or update on public.teacher_class_rates for each row execute function private.validate_branch_links();
drop trigger if exists validate_salary_statement_branch on public.salary_statements;
create trigger validate_salary_statement_branch before insert or update on public.salary_statements for each row execute function private.validate_branch_links();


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


-- Calculate payroll from approved completed lessons and the effective class rate.
create or replace function public.generate_teacher_salary_statement(
 p_teacher_id uuid, p_period_start date, p_period_end date
) returns public.salary_statements
language plpgsql security definer set search_path=''
as $$
declare v_branch uuid; v_count integer; v_gross numeric(12,2); v_result public.salary_statements;
begin
 if p_period_start is null or p_period_end is null or p_period_end<p_period_start then
   raise exception 'A valid payroll period is required';
 end if;
 select branch_id into v_branch from public.teachers where id=p_teacher_id and employment_status='active';
 if v_branch is null or not private.can_manage_students(v_branch) then
   raise exception 'Not authorized to prepare payroll for this teacher';
 end if;
 select count(*),coalesce(sum(r.rate),0)::numeric(12,2) into v_count,v_gross
 from public.teacher_class_records cr
 join lateral (
   select tcr.rate_per_class as rate
   from public.teacher_class_rates tcr
   where tcr.teacher_id=cr.teacher_id and tcr.branch_id=cr.branch_id
     and (tcr.class_id is null or tcr.class_id=cr.class_id)
     and tcr.effective_from<=cr.class_date
     and (tcr.effective_to is null or tcr.effective_to>=cr.class_date)
   order by (tcr.class_id is not null) desc,tcr.effective_from desc
   limit 1
 ) r on true
 where cr.teacher_id=p_teacher_id and cr.branch_id=v_branch
   and cr.class_date between p_period_start and p_period_end
   and cr.status='completed' and cr.approved_by is not null;
 if v_count=0 then raise exception 'No approved completed classes with an effective rate were found'; end if;
 insert into public.salary_statements(branch_id,teacher_id,period_start,period_end,completed_classes,gross_amount,status)
 values(v_branch,p_teacher_id,p_period_start,p_period_end,v_count,v_gross,'draft')
 returning * into v_result;
 return v_result;
end; $$;
revoke all on function public.generate_teacher_salary_statement(uuid,date,date) from public;
grant execute on function public.generate_teacher_salary_statement(uuid,date,date) to authenticated;

-- Notify institutional managers when staff submit an approval or attendance correction.
create or replace function private.notify_branch_managers()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_title text; v_body text; v_manager record;
begin
 if tg_table_name='approval_requests' then
   v_title:='Approval request submitted';
   v_body:=coalesce(new.request_type,'Request')||' requires review.';
 else
   v_title:='Attendance correction requested';
   v_body:='A teacher submitted an attendance correction for review.';
 end if;
 for v_manager in
   select m.user_id from public.branch_memberships m
   where m.branch_id=new.branch_id and m.role='branch_manager' and m.is_active
 loop
   insert into public.notifications(branch_id,recipient_user_id,title,body)
   values(new.branch_id,v_manager.user_id,v_title,v_body);
 end loop;
 if not exists(select 1 from public.profiles p where p.system_role='director' and p.is_active) then
   return new;
 end if;
 insert into public.notifications(branch_id,recipient_user_id,title,body)
 select new.branch_id,p.id,v_title,v_body from public.profiles p
 where p.system_role='director' and p.is_active;
 return new;
end; $$;
revoke all on function private.notify_branch_managers() from public;
drop trigger if exists notify_approval_request on public.approval_requests;
create trigger notify_approval_request after insert on public.approval_requests
for each row execute function private.notify_branch_managers();
drop trigger if exists notify_attendance_correction on public.attendance_correction_requests;
create trigger notify_attendance_correction after insert on public.attendance_correction_requests
for each row execute function private.notify_branch_managers();

-- Parent/student account linking is performed by institution managers in the authenticated app.


-- Private document bucket. Files are stored under <branch UUID>/<filename>.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('education-documents','education-documents',false,20971520,
 array['application/pdf','image/jpeg','image/png','image/webp','text/csv','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
on conflict(id) do update set public=false,file_size_limit=20971520;
drop policy if exists "institution managers upload documents" on storage.objects;
create policy "institution managers upload documents" on storage.objects
for insert to authenticated with check (
 bucket_id='education-documents'
 and private.can_manage_students(((storage.foldername(name))[1])::uuid)
);
drop policy if exists "institution managers read documents" on storage.objects;
create policy "institution managers read documents" on storage.objects
for select to authenticated using (
 bucket_id='education-documents'
 and private.can_manage_students(((storage.foldername(name))[1])::uuid)
);
drop policy if exists "institution managers update documents" on storage.objects;
create policy "institution managers update documents" on storage.objects
for update to authenticated using (
 bucket_id='education-documents'
 and private.can_manage_students(((storage.foldername(name))[1])::uuid)
) with check (
 bucket_id='education-documents'
 and private.can_manage_students(((storage.foldername(name))[1])::uuid)
);
drop policy if exists "institution managers delete documents" on storage.objects;
create policy "institution managers delete documents" on storage.objects
for delete to authenticated using (
 bucket_id='education-documents'
 and private.can_manage_students(((storage.foldername(name))[1])::uuid)
);

drop policy if exists "finance users view payments" on public.payments;
create policy "finance and linked families view payments" on public.payments
for select to authenticated using (
 private.can_manage_finance(branch_id) or private.is_linked_student(student_id)
);

create or replace function private.is_assigned_teacher_in_division(p_branch_id uuid,p_division_id uuid)
returns boolean language sql stable security definer set search_path=''
as $$
 select exists(select 1 from public.teacher_class_assignments a
   join public.teachers t on t.id=a.teacher_id
   join public.classes c on c.id=a.class_id
   join public.branch_memberships m on m.user_id=t.user_id and m.branch_id=t.branch_id
   join public.profiles p on p.id=t.user_id
   where t.user_id=(select auth.uid()) and t.branch_id=p_branch_id
     and m.role='teacher' and m.is_active and p.is_active
     and a.branch_id=p_branch_id and a.is_active and t.employment_status='active'
     and (p_division_id is null or c.division_id=p_division_id));
$$;
revoke all on function private.is_assigned_teacher_in_division(uuid,uuid) from public;
grant execute on function private.is_assigned_teacher_in_division(uuid,uuid) to authenticated;

drop policy if exists "branch users view enrolments" on public.class_enrolments;
create policy "authorized users view class enrolments" on public.class_enrolments
for select to authenticated using (
 exists(select 1 from public.classes c where c.id=class_id and (
   private.has_branch_role(c.branch_id,array['branch_manager']::text[])
   or private.is_assigned_teacher(c.branch_id,c.id)
 ))
 or private.is_linked_student(student_id)
);

drop policy if exists "branch users view classes" on public.classes;
create policy "authorized users view classes" on public.classes
for select to authenticated using (
 private.has_branch_role(branch_id,array['branch_manager','accountant']::text[])
 or private.is_assigned_teacher(branch_id,id)
 or private.is_enrolled_student(id)
);

drop policy if exists "teachers and managers view salary rates" on public.teacher_class_rates;
create policy "teachers view own rates and managers view branch rates" on public.teacher_class_rates
for select to authenticated using (
 private.can_manage_students(branch_id)
 or exists(select 1 from public.teachers t where t.id=teacher_id and t.user_id=(select auth.uid()))
);

drop policy if exists "branch staff view teacher class records" on public.teacher_class_records;
create policy "assigned teachers view own class records" on public.teacher_class_records
for select to authenticated using (
 private.can_manage_students(branch_id)
 or (private.is_assigned_teacher(branch_id,class_id)
   and exists(select 1 from public.teachers t where t.id=teacher_id and t.user_id=(select auth.uid())))
);

drop policy if exists "staff and linked families view published marks" on public.examination_marks;
create policy "assigned teachers and linked families view published marks" on public.examination_marks
for select to authenticated using (
 exists(select 1 from public.examinations e where e.id=examination_id
   and (private.has_branch_role(e.branch_id,array['branch_manager']::text[])
     or private.is_assigned_teacher_in_division(e.branch_id,e.division_id)))
 or (published_at is not null
   and exists(select 1 from public.examinations e where e.id=examination_id and e.status='published')
   and private.is_linked_student(student_id))
);

-- Teachers submit lesson completion for approval; only managers can approve it.
create policy "assigned teachers submit class delivery for approval" on public.teacher_class_records
for insert to authenticated with check (
 teacher_id in (select t.id from public.teachers t where t.user_id=(select auth.uid()) and t.branch_id=teacher_class_records.branch_id and t.employment_status='active')
 and status='pending_approval' and approved_by is null
 and private.is_assigned_teacher(branch_id,class_id)
);

-- Restrict notification updates to the read marker only.
revoke update on public.notifications from authenticated;
grant update(read_at) on public.notifications to authenticated;

drop policy if exists "assigned teachers submit attendance" on public.attendance_records;
create policy "assigned teachers submit attendance" on public.attendance_records
for insert to authenticated with check (
 marked_by=(select auth.uid())
 and (private.has_branch_role(branch_id,array['branch_manager']::text[])
   or private.is_assigned_teacher(branch_id,class_id))
 and exists(select 1 from public.students s where s.id=student_id and s.branch_id=branch_id)
 and exists(select 1 from public.classes c where c.id=class_id and c.branch_id=branch_id)
 and exists(select 1 from public.class_enrolments ce where ce.class_id=attendance_records.class_id
   and ce.student_id=attendance_records.student_id and (ce.ended_at is null or ce.ended_at>=attendance_records.attendance_date))
);

drop policy if exists "assigned teachers enter marks" on public.examination_marks;
drop policy if exists "branch staff enter marks" on public.examination_marks;
create policy "assigned teachers enter marks" on public.examination_marks
for insert to authenticated with check (
 entered_by=(select auth.uid())
 and exists(select 1 from public.examinations e
   join public.students s on s.id=student_id and s.branch_id=e.branch_id
   where e.id=examination_id and
     (private.has_branch_role(e.branch_id,array['branch_manager']::text[])
       or exists(select 1 from public.classes c
         join public.class_enrolments ce on ce.class_id=c.id and ce.student_id=examination_marks.student_id
         where c.branch_id=e.branch_id and (e.division_id is null or c.division_id=e.division_id)
           and private.is_assigned_teacher(e.branch_id,c.id))))
);

create or replace function private.notify_workflow_result()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_user uuid; v_title text; v_body text;
begin
 if new.status is not distinct from old.status then return new; end if;
 if tg_table_name='approval_requests' then
   v_user:=new.requested_by; v_title:='Approval request reviewed';
   v_body:='Your '||new.request_type||' request was '||new.status||'.';
 elsif tg_table_name='attendance_correction_requests' then
   v_user:=new.requested_by; v_title:='Attendance correction reviewed';
   v_body:='Your attendance correction request was '||new.status||'.';
 else
   select user_id into v_user from public.teachers where id=new.teacher_id;
   v_title:='Class delivery reviewed'; v_body:='Your submitted class delivery was '||new.status||'.';
 end if;
 if v_user is not null then
   insert into public.notifications(branch_id,recipient_user_id,title,body)
   values(new.branch_id,v_user,v_title,v_body);
 end if;
 return new;
end; $$;
revoke all on function private.notify_workflow_result() from public;
drop trigger if exists notify_approval_result on public.approval_requests;
create trigger notify_approval_result after update of status on public.approval_requests
for each row execute function private.notify_workflow_result();
drop trigger if exists notify_attendance_correction_result on public.attendance_correction_requests;
create trigger notify_attendance_correction_result after update of status on public.attendance_correction_requests
for each row execute function private.notify_workflow_result();
drop trigger if exists notify_class_delivery_result on public.teacher_class_records;
create trigger notify_class_delivery_result after update of status on public.teacher_class_records
for each row execute function private.notify_workflow_result();

grant insert on public.parent_student_links to authenticated;

create or replace function private.is_branch_manager(p_branch_id uuid)
returns boolean language sql stable security definer set search_path=''
as $$
 select exists(select 1 from public.branch_memberships m
   join public.profiles p on p.id=m.user_id
   where m.user_id=(select auth.uid()) and m.branch_id=p_branch_id
     and m.role='branch_manager' and m.is_active and p.is_active);
$$;
revoke all on function private.is_branch_manager(uuid) from public;
grant execute on function private.is_branch_manager(uuid) to authenticated;

drop policy if exists "memberships visible to self director or branch manager" on public.branch_memberships;
create policy "memberships visible to self director or branch manager" on public.branch_memberships
for select to authenticated using (
 user_id=(select auth.uid()) or private.is_director() or private.is_branch_manager(branch_id)
);

drop policy if exists "managers review salary statements" on public.salary_statements;
create policy "director controls payroll authorization" on public.salary_statements
for update to authenticated using (private.is_director())
with check (private.is_director());
create policy "branch managers approve draft payroll only" on public.salary_statements
for update to authenticated using (
 private.can_manage_students(branch_id) and not private.is_director() and status='draft'
) with check (
 private.can_manage_students(branch_id) and not private.is_director()
 and status='manager_approved' and reviewed_by=(select auth.uid())
);

-- Salary statements must be generated by the approved-class payroll RPC, never manually inserted from the browser.
revoke insert on public.salary_statements from authenticated;

-- Approval transitions must be attributable to the authenticated reviewer.
drop policy if exists "branch managers review corrections" on public.attendance_correction_requests;
create policy "branch managers review pending corrections" on public.attendance_correction_requests
for update to authenticated using (
 private.can_manage_students(branch_id) and status='pending'
) with check (
 private.can_manage_students(branch_id) and status in ('approved','rejected')
 and reviewed_by=(select auth.uid())
);
drop policy if exists "managers review approval requests" on public.approval_requests;
create policy "managers review pending approval requests" on public.approval_requests
for update to authenticated using (
 private.can_manage_students(branch_id) and status='pending'
) with check (
 private.can_manage_students(branch_id) and status in ('approved','rejected')
 and reviewed_by=(select auth.uid())
);

-- Managers can create pending lesson records and approve/reject them; only the Director can override reviewed records.
drop policy if exists "managers manage class records" on public.teacher_class_records;
create policy "managers and teachers view class records" on public.teacher_class_records
for select to authenticated using (
 private.can_manage_students(branch_id)
 or (private.is_assigned_teacher(branch_id,class_id)
   and exists(select 1 from public.teachers t where t.id=teacher_id and t.user_id=(select auth.uid())))
);
create policy "managers create pending class records" on public.teacher_class_records
for insert to authenticated with check (
 private.can_manage_students(branch_id) and status='pending_approval' and approved_by is null
);
create policy "managers review pending class records" on public.teacher_class_records
for update to authenticated using (
 private.can_manage_students(branch_id) and not private.is_director() and status='pending_approval'
) with check (
 private.can_manage_students(branch_id) and not private.is_director()
 and status in ('completed','not_conducted') and approved_by=(select auth.uid())
);
create policy "director overrides class records" on public.teacher_class_records
for update to authenticated using (private.is_director())
with check (private.is_director());


create or replace function public.review_attendance_correction(
 p_request_id uuid,p_decision text,p_review_note text default null
) returns public.attendance_correction_requests
language plpgsql security definer set search_path=''
as $$
declare v_request public.attendance_correction_requests; v_result public.attendance_correction_requests;
begin
 if p_decision not in ('approved','rejected') then raise exception 'Decision must be approved or rejected'; end if;
 select * into v_request from public.attendance_correction_requests where id=p_request_id for update;
 if not found then raise exception 'Attendance correction request not found'; end if;
 if v_request.status<>'pending' then raise exception 'This correction request has already been reviewed'; end if;
 if not private.can_manage_students(v_request.branch_id) then raise exception 'Not authorized to review this institution correction'; end if;
 if p_decision='approved' then
   update public.attendance_records set status=v_request.requested_status
   where id=v_request.attendance_record_id and branch_id=v_request.branch_id;
   if not found then raise exception 'Original attendance record was not found'; end if;
 end if;
 update public.attendance_correction_requests
 set status=p_decision,reviewed_by=(select auth.uid()),reviewed_at=now(),review_note=p_review_note
 where id=p_request_id returning * into v_result;
 return v_result;
end; $$;
revoke all on function public.review_attendance_correction(uuid,text,text) from public;
grant execute on function public.review_attendance_correction(uuid,text,text) to authenticated;

drop trigger if exists audit_attendance_updates on public.attendance_records;
create trigger audit_attendance_updates after update on public.attendance_records
for each row execute function private.capture_audit_log();

-- Force correction reviews through the atomic RPC so status and attendance cannot diverge.
revoke update on public.attendance_correction_requests from authenticated;

-- Extend the audit trail to operational, staffing and financial writes.
drop trigger if exists audit_teacher_assignments on public.teacher_class_assignments;
create trigger audit_teacher_assignments after insert or update or delete on public.teacher_class_assignments
for each row execute function private.capture_audit_log();
drop trigger if exists audit_teacher_class_records on public.teacher_class_records;
create trigger audit_teacher_class_records after insert or update on public.teacher_class_records
for each row execute function private.capture_audit_log();
drop trigger if exists audit_payments on public.payments;
create trigger audit_payments after insert on public.payments
for each row execute function private.capture_audit_log();
drop trigger if exists audit_fee_accounts on public.student_fee_accounts;
create trigger audit_fee_accounts after insert or update on public.student_fee_accounts
for each row execute function private.capture_audit_log();
drop trigger if exists audit_timetable on public.timetable_entries;
create trigger audit_timetable after insert or update or delete on public.timetable_entries
for each row execute function private.capture_audit_log();
drop trigger if exists audit_teacher_rates on public.teacher_class_rates;
create trigger audit_teacher_rates after insert or update on public.teacher_class_rates
for each row execute function private.capture_audit_log();
drop trigger if exists audit_teachers on public.teachers;
create trigger audit_teachers after insert or update on public.teachers
for each row execute function private.capture_audit_log();

create or replace function private.protect_reviewed_workflows()
returns trigger language plpgsql set search_path=''
as $$
begin
 if private.is_director() then return new; end if;
 if tg_table_name='salary_statements' then
   if old.status<>'draft' or new.status<>'manager_approved'
     or new.reviewed_by is distinct from (select auth.uid())
     or new.branch_id is distinct from old.branch_id
     or new.teacher_id is distinct from old.teacher_id
     or new.period_start is distinct from old.period_start
     or new.period_end is distinct from old.period_end
     or new.completed_classes is distinct from old.completed_classes
     or new.gross_amount is distinct from old.gross_amount
     or new.authorized_by is distinct from old.authorized_by
     or new.created_at is distinct from old.created_at
   then raise exception 'Managers may only approve an unchanged draft payroll statement'; end if;
 elsif tg_table_name='teacher_class_records' then
   if old.status<>'pending_approval' or new.status not in ('completed','not_conducted')
     or new.approved_by is distinct from (select auth.uid())
     or new.branch_id is distinct from old.branch_id
     or new.teacher_id is distinct from old.teacher_id
     or new.class_id is distinct from old.class_id
     or new.class_date is distinct from old.class_date
     or new.timetable_entry_id is distinct from old.timetable_entry_id
     or new.created_at is distinct from old.created_at
   then raise exception 'Managers may only approve or reject an unchanged pending class record'; end if;
 end if;
 return new;
end; $$;
revoke all on function private.protect_reviewed_workflows() from public;
drop trigger if exists protect_salary_statement_review on public.salary_statements;
create trigger protect_salary_statement_review before update on public.salary_statements
for each row execute function private.protect_reviewed_workflows();
drop trigger if exists protect_class_delivery_review on public.teacher_class_records;
create trigger protect_class_delivery_review before update on public.teacher_class_records
for each row execute function private.protect_reviewed_workflows();

create unique index if not exists salary_statements_teacher_period_unique
on public.salary_statements(teacher_id,period_start,period_end);
create unique index if not exists teacher_class_records_timetable_unique
on public.teacher_class_records(timetable_entry_id) where timetable_entry_id is not null;
drop policy if exists "assigned teachers view own class records" on public.teacher_class_records;

create or replace function private.protect_approval_request_reviews()
returns trigger language plpgsql set search_path=''
as $$
begin
 if private.is_director() then return new; end if;
 if old.status<>'pending' or new.status not in ('approved','rejected')
   or new.reviewed_by is distinct from (select auth.uid())
   or new.branch_id is distinct from old.branch_id
   or new.requested_by is distinct from old.requested_by
   or new.request_type is distinct from old.request_type
   or new.payload is distinct from old.payload
   or new.reason is distinct from old.reason
   or new.created_at is distinct from old.created_at
 then raise exception 'Managers may only approve or reject an unchanged pending request'; end if;
 return new;
end; $$;
revoke all on function private.protect_approval_request_reviews() from public;
drop trigger if exists protect_approval_request_review on public.approval_requests;
create trigger protect_approval_request_review before update on public.approval_requests
for each row execute function private.protect_approval_request_reviews();
