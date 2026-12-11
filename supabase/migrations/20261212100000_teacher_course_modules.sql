-- Teacher-created subject modules with private, authenticated downloads.
create table if not exists public.course_modules (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id) on delete cascade,
  teacher_id uuid not null references public.teachers(id) on delete restrict,
  subject text not null check (length(btrim(subject)) between 1 and 120),
  title text not null check (length(btrim(title)) between 1 and 180),
  description text,
  content text,
  file_path text,
  file_name text,
  file_type text,
  file_size bigint check (file_size is null or file_size >= 0),
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint course_modules_file_metadata_check check (
    (file_path is null and file_name is null and file_type is null and file_size is null)
    or (file_path is not null and file_name is not null)
  )
);

create index if not exists course_modules_branch_updated_idx
  on public.course_modules (branch_id, updated_at desc);
create index if not exists course_modules_teacher_idx
  on public.course_modules (teacher_id);

alter table public.course_modules enable row level security;

grant select, insert, update, delete on public.course_modules to authenticated;

create policy "course modules visible to institution members"
on public.course_modules for select to authenticated
using (private.has_branch_role(branch_id));

create policy "teachers create their own course modules"
on public.course_modules for insert to authenticated
with check (
  created_by = (select auth.uid())
  and exists (
    select 1 from public.teachers t
    where t.id = teacher_id
      and t.branch_id = course_modules.branch_id
      and t.user_id = (select auth.uid())
      and t.employment_status = 'active'
  )
  and private.has_branch_role(branch_id, array['teacher']::text[])
);

create policy "teachers managers and director edit course modules"
on public.course_modules for update to authenticated
using (
  private.has_branch_role(branch_id, array['branch_manager']::text[])
  or (
    teacher_id in (
      select t.id from public.teachers t
      where t.user_id = (select auth.uid())
        and t.branch_id = course_modules.branch_id
    )
    and private.has_branch_role(branch_id, array['teacher']::text[])
  )
)
with check (
  private.has_branch_role(branch_id, array['branch_manager']::text[])
  or (
    teacher_id in (
      select t.id from public.teachers t
      where t.user_id = (select auth.uid())
        and t.branch_id = course_modules.branch_id
    )
    and private.has_branch_role(branch_id, array['teacher']::text[])
  )
);

create policy "managers and directors remove course modules"
on public.course_modules for delete to authenticated
using (private.has_branch_role(branch_id, array['branch_manager']::text[]));

-- A dedicated private bucket keeps module files inaccessible without an authenticated,
-- institution-scoped request. Students can read/download; only teachers/managers can write.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'course-modules',
  'course-modules',
  false,
  31457280,
  array[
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
    'video/mp4',
    'application/octet-stream'
  ]
)
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "course module files visible to institution members" on storage.objects;
create policy "course module files visible to institution members"
on storage.objects for select to authenticated
using (
  bucket_id = 'course-modules'
  and exists (
    select 1 from public.course_modules cm
    where cm.file_path = storage.objects.name
      and private.has_branch_role(cm.branch_id)
  )
);

drop policy if exists "teachers and managers upload course module files" on storage.objects;
create policy "teachers and managers upload course module files"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'course-modules'
  and exists (
    select 1 from public.course_modules cm
    where cm.id::text = (storage.foldername(storage.objects.name))[2]
      and cm.branch_id::text = (storage.foldername(storage.objects.name))[1]
      and (
        private.has_branch_role(cm.branch_id, array['branch_manager']::text[])
        or (
          cm.teacher_id in (
            select t.id from public.teachers t
            where t.user_id = (select auth.uid())
              and t.branch_id = cm.branch_id
          )
          and private.has_branch_role(cm.branch_id, array['teacher']::text[])
        )
      )
  )
);

drop policy if exists "teachers and managers replace course module files" on storage.objects;
create policy "teachers and managers replace course module files"
on storage.objects for update to authenticated
using (
  bucket_id = 'course-modules'
  and exists (
    select 1 from public.course_modules cm
    where cm.file_path = storage.objects.name
      and (
        private.has_branch_role(cm.branch_id, array['branch_manager']::text[])
        or (
          cm.teacher_id in (select t.id from public.teachers t where t.user_id = (select auth.uid()) and t.branch_id = cm.branch_id)
          and private.has_branch_role(cm.branch_id, array['teacher']::text[])
        )
      )
  )
)
with check (bucket_id = 'course-modules');

drop policy if exists "teachers and managers delete course module files" on storage.objects;
create policy "teachers and managers delete course module files"
on storage.objects for delete to authenticated
using (
  bucket_id = 'course-modules'
  and exists (
    select 1 from public.course_modules cm
    where cm.file_path = storage.objects.name
      and (
        private.has_branch_role(cm.branch_id, array['branch_manager']::text[])
        or (
          cm.teacher_id in (select t.id from public.teachers t where t.user_id = (select auth.uid()) and t.branch_id = cm.branch_id)
          and private.has_branch_role(cm.branch_id, array['teacher']::text[])
        )
      )
  )
);
