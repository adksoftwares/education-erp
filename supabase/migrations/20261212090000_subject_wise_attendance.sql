-- Subject-wise attendance register.
alter table public.attendance_records add column if not exists subject text;
alter table public.attendance_records drop constraint if exists attendance_records_class_id_student_id_attendance_date_key;
create unique index if not exists attendance_records_subject_day_unique
  on public.attendance_records(class_id, student_id, attendance_date, coalesce(subject, ''));

drop policy if exists "assigned teachers submit attendance" on public.attendance_records;
create policy "assigned teachers submit attendance" on public.attendance_records
for insert to authenticated with check (
  marked_by = (select auth.uid())
  and (
    private.has_branch_role(branch_id, array['branch_manager']::text[])
    or exists (
      select 1
      from public.teachers t
      join public.teacher_class_assignments a on a.teacher_id = t.id
      where t.user_id = (select auth.uid())
        and t.branch_id = attendance_records.branch_id
        and t.employment_status = 'active'
        and a.branch_id = attendance_records.branch_id
        and a.class_id = attendance_records.class_id
        and a.subject = attendance_records.subject
        and a.is_active
    )
  )
  and exists (select 1 from public.students s where s.id = student_id and s.branch_id = attendance_records.branch_id)
  and exists (select 1 from public.classes c where c.id = class_id and c.branch_id = attendance_records.branch_id)
  and exists (
    select 1 from public.class_enrolments ce
    where ce.class_id = attendance_records.class_id
      and ce.student_id = attendance_records.student_id
      and (ce.ended_at is null or ce.ended_at >= attendance_records.attendance_date)
  )
);
