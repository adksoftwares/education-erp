-- Security hardening: course-modules storage policy + MIME restriction,
-- immutable course_modules ownership/audit columns, and expanded audit triggers.

-- 1. Restrict course-modules bucket MIME types (remove generic application/octet-stream).
update storage.buckets
set allowed_mime_types = array[
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/plain',
  'image/jpeg',
  'image/png',
  'video/mp4'
]
where id = 'course-modules';

-- 2. Enforce path + ownership checks on course-modules storage UPDATE policy.
drop policy if exists "teachers and managers replace course module files" on storage.objects;
create policy "teachers and managers replace course module files"
on storage.objects for update to authenticated
using (
  bucket_id = 'course-modules'
  and exists (
    select 1 from public.course_modules cm
    where cm.file_path = storage.objects.name
      and cm.branch_id::text = (storage.foldername(storage.objects.name))[1]
      and cm.id::text = (storage.foldername(storage.objects.name))[2]
      and (
        private.has_branch_role(cm.branch_id, array['branch_manager']::text[])
        or (
          private.is_own_teacher_record(cm.teacher_id, cm.branch_id)
          and private.has_branch_role(cm.branch_id, array['teacher']::text[])
        )
      )
  )
)
with check (
  bucket_id = 'course-modules'
  and exists (
    select 1 from public.course_modules cm
    where cm.branch_id::text = (storage.foldername(storage.objects.name))[1]
      and cm.id::text = (storage.foldername(storage.objects.name))[2]
      and (
        private.has_branch_role(cm.branch_id, array['branch_manager']::text[])
        or (
          private.is_own_teacher_record(cm.teacher_id, cm.branch_id)
          and private.has_branch_role(cm.branch_id, array['teacher']::text[])
        )
      )
  )
);

-- 3. Prevent tampering with immutable ownership/audit fields on course_modules.
create or replace function private.guard_course_module_immutable_fields()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.id is distinct from old.id
     or new.branch_id is distinct from old.branch_id
     or new.teacher_id is distinct from old.teacher_id
     or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at then
    raise exception 'Course module identity, institution, teacher and creator cannot be modified';
  end if;
  return new;
end;
$$;

revoke all on function private.guard_course_module_immutable_fields() from public;

drop trigger if exists guard_course_module_immutable_fields on public.course_modules;
create trigger guard_course_module_immutable_fields
before update on public.course_modules
for each row execute function private.guard_course_module_immutable_fields();

-- 4. Expand audit logging across critical identity, membership, academic and content tables.
drop trigger if exists audit_profiles on public.profiles;
create trigger audit_profiles
after insert or update or delete on public.profiles
for each row execute function private.capture_audit_log();

drop trigger if exists audit_branch_membership_lifecycle on public.branch_memberships;
create trigger audit_branch_membership_lifecycle
after insert or update or delete on public.branch_memberships
for each row execute function private.capture_audit_log();

drop trigger if exists audit_examination_marks on public.examination_marks;
create trigger audit_examination_marks
after insert or update or delete on public.examination_marks
for each row execute function private.capture_audit_log();

drop trigger if exists audit_course_modules on public.course_modules;
create trigger audit_course_modules
after insert or update or delete on public.course_modules
for each row execute function private.capture_audit_log();

drop trigger if exists audit_parent_student_links on public.parent_student_links;
create trigger audit_parent_student_links
after insert or update or delete on public.parent_student_links
for each row execute function private.capture_audit_log();
