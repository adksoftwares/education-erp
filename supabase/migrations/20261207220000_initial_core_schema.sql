-- Core schema for Good Shepherd International School + Victorian Academy.
-- Apply only after creating a Supabase project and reviewing this migration.
create extension if not exists pgcrypto;

create schema if not exists private;

create table public.branches (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  email text,
  system_role text not null default 'user'
    check (system_role in ('director','user')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.branch_memberships (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  branch_id uuid not null references public.branches(id),
  role text not null check (role in (
    'branch_manager','accountant','teacher','student','parent'
  )),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (user_id, branch_id, role)
);

create table public.divisions (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id) on delete cascade,
  code text not null,
  name text not null,
  is_active boolean not null default true,
  unique (branch_id, code)
);

create table public.students (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id),
  division_id uuid references public.divisions(id),
  student_number text not null,
  linked_user_id uuid unique references public.profiles(id),
  registration_reference text,
  full_name text not null,
  date_of_birth date,
  gender text,
  phone text,
  email text,
  address text,
  status text not null default 'active'
    check (status in ('active','inactive','transferred','graduated')),
  imported_source text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (branch_id, student_number),
  unique (branch_id, registration_reference)
);

create table public.parent_student_links (
  parent_user_id uuid not null references public.profiles(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  relationship text,
  is_verified boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (parent_user_id, student_id)
);

create table public.teachers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  branch_id uuid not null references public.branches(id),
  employee_number text not null,
  qualifications text,
  phone text,
  employment_status text not null default 'active'
    check (employment_status in ('active','inactive','on_leave')),
  created_at timestamptz not null default now(),
  unique (branch_id, employee_number),
  unique (user_id, branch_id)
);

create table public.courses (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id),
  division_id uuid references public.divisions(id),
  name text not null,
  course_code text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (branch_id, course_code)
);

create table public.classes (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id),
  division_id uuid references public.divisions(id),
  course_id uuid references public.courses(id),
  name text not null,
  academic_year integer,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.class_enrolments (
  class_id uuid not null references public.classes(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  enrolled_at date not null default current_date,
  ended_at date,
  primary key (class_id, student_id)
);

create table public.timetable_entries (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id),
  class_id uuid not null references public.classes(id),
  teacher_id uuid not null references public.teachers(id),
  classroom text,
  subject text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'draft'
    check (status in ('draft','published','cancelled')),
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);

create table public.attendance_records (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id),
  class_id uuid not null references public.classes(id),
  student_id uuid not null references public.students(id),
  timetable_entry_id uuid references public.timetable_entries(id),
  attendance_date date not null,
  status text not null check (status in ('present','absent','late','excused')),
  marked_by uuid not null references public.profiles(id),
  submitted_at timestamptz not null default now(),
  unique (class_id, student_id, attendance_date)
);

create table public.attendance_correction_requests (
  id uuid primary key default gen_random_uuid(),
  attendance_record_id uuid not null references public.attendance_records(id),
  branch_id uuid not null references public.branches(id),
  requested_by uuid not null references public.profiles(id),
  requested_status text not null
    check (requested_status in ('present','absent','late','excused')),
  reason text not null,
  status text not null default 'pending'
    check (status in ('pending','approved','rejected')),
  reviewed_by uuid references public.profiles(id),
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now()
);

create table public.examinations (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id),
  division_id uuid references public.divisions(id),
  name text not null,
  exam_date date,
  academic_year integer,
  status text not null default 'draft'
    check (status in ('draft','published','completed')),
  created_at timestamptz not null default now()
);

create table public.examination_marks (
  id uuid primary key default gen_random_uuid(),
  examination_id uuid not null references public.examinations(id) on delete cascade,
  student_id uuid not null references public.students(id),
  subject text not null,
  marks numeric(7,2) not null check (marks >= 0),
  maximum_marks numeric(7,2) not null check (maximum_marks > 0),
  entered_by uuid references public.profiles(id),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  unique (examination_id, student_id, subject),
  check (marks <= maximum_marks)
);

create table public.fee_structures (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id),
  division_id uuid references public.divisions(id),
  course_id uuid references public.courses(id),
  fee_name text not null,
  amount numeric(12,2) not null check (amount >= 0),
  currency text not null default 'LKR',
  effective_from date not null default current_date,
  effective_to date,
  is_active boolean not null default true,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  check (effective_to is null or effective_to >= effective_from)
);

create table public.student_fee_accounts (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id),
  student_id uuid not null references public.students(id),
  fee_structure_id uuid references public.fee_structures(id),
  description text not null,
  amount_due numeric(12,2) not null check (amount_due >= 0),
  due_date date,
  academic_period text,
  created_at timestamptz not null default now()
);

-- Payment records are append-only. Corrections must be represented by a reversal/adjustment.
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id),
  student_id uuid not null references public.students(id),
  fee_account_id uuid references public.student_fee_accounts(id),
  receipt_number text not null,
  amount numeric(12,2) not null check (amount > 0),
  currency text not null default 'LKR',
  payment_method text not null
    check (payment_method in ('cash','bank_transfer','card','online','other')),
  paid_at timestamptz not null default now(),
  recorded_by uuid not null references public.profiles(id),
  reversal_of uuid references public.payments(id),
  notes text,
  created_at timestamptz not null default now(),
  unique (branch_id, receipt_number)
);

create table public.teacher_class_rates (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id),
  teacher_id uuid not null references public.teachers(id),
  class_id uuid references public.classes(id),
  rate_per_class numeric(12,2) not null check (rate_per_class >= 0),
  currency text not null default 'LKR',
  effective_from date not null default current_date,
  effective_to date,
  created_at timestamptz not null default now()
);

create table public.teacher_class_records (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id),
  teacher_id uuid not null references public.teachers(id),
  class_id uuid not null references public.classes(id),
  timetable_entry_id uuid references public.timetable_entries(id),
  class_date date not null,
  status text not null check (status in ('completed','cancelled','not_conducted','pending_approval')),
  approved_by uuid references public.profiles(id),
  approved_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.salary_statements (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id),
  teacher_id uuid not null references public.teachers(id),
  period_start date not null,
  period_end date not null,
  completed_classes integer not null default 0 check (completed_classes >= 0),
  gross_amount numeric(12,2) not null default 0 check (gross_amount >= 0),
  status text not null default 'draft'
    check (status in ('draft','manager_approved','director_authorized','paid')),
  reviewed_by uuid references public.profiles(id),
  authorized_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  check (period_end >= period_start)
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid references public.branches(id),
  recipient_user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  body text not null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.approval_requests (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id),
  requested_by uuid not null references public.profiles(id),
  request_type text not null,
  payload jsonb not null default '{}'::jsonb,
  reason text,
  status text not null default 'pending'
    check (status in ('pending','approved','rejected')),
  reviewed_by uuid references public.profiles(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.audit_logs (
  id bigint generated always as identity primary key,
  actor_user_id uuid references public.profiles(id),
  branch_id uuid references public.branches(id),
  action text not null,
  table_name text not null,
  record_id text,
  old_data jsonb,
  new_data jsonb,
  created_at timestamptz not null default now()
);

create index students_branch_name_idx on public.students(branch_id, full_name);
create index teachers_branch_idx on public.teachers(branch_id);
create index timetable_branch_start_idx on public.timetable_entries(branch_id, starts_at);
create index attendance_branch_date_idx on public.attendance_records(branch_id, attendance_date);
create index attendance_student_idx on public.attendance_records(student_id);
create index payments_branch_paid_idx on public.payments(branch_id, paid_at desc);
create index fee_accounts_student_idx on public.student_fee_accounts(student_id);
create index memberships_user_idx on public.branch_memberships(user_id);
create index parent_links_student_idx on public.parent_student_links(student_id);
create index notifications_recipient_idx on public.notifications(recipient_user_id, created_at desc);

-- Seed the two named institutions and the Academy's four required divisions.
insert into public.branches (code, name) values
  ('GSIS', 'Good Shepherd International School'),
  ('VA', 'Victorian Academy')
on conflict (code) do nothing;

insert into public.divisions (branch_id, code, name)
select b.id, d.code, d.name
from public.branches b
cross join (values
  ('IELTS','IELTS'),
  ('DIPLOMA','Diploma Courses'),
  ('EVENING','Evening Classes'),
  ('ABACUS','Abacus')
) as d(code,name)
where b.code = 'VA'
on conflict (branch_id, code) do nothing;

-- Membership helpers are kept outside the exposed public schema.
create or replace function private.is_director()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and p.system_role = 'director'
      and p.is_active
  );
$$;

create or replace function private.has_branch_role(p_branch_id uuid, p_roles text[] default null)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select private.is_director() or exists (
    select 1
    from public.branch_memberships m
    join public.profiles p on p.id = m.user_id
    where m.user_id = (select auth.uid())
      and m.branch_id = p_branch_id
      and m.is_active
      and p.is_active
      and (p_roles is null or m.role = any(p_roles))
  );
$$;

create or replace function private.can_manage_students(p_branch_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select private.is_director() or private.has_branch_role(
    p_branch_id, array['branch_manager']::text[]
  );
$$;

create or replace function private.can_manage_finance(p_branch_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select private.is_director()
    or exists (
      select 1
      from public.branch_memberships m
      join public.branches b on b.id = m.branch_id
      join public.profiles p on p.id = m.user_id
      where m.user_id = (select auth.uid())
        and m.branch_id = p_branch_id
        and m.is_active and p.is_active
        and (
          (b.code = 'GSIS' and m.role = 'accountant')
          or (b.code = 'VA' and m.role = 'branch_manager')
        )
    );
$$;

revoke all on function private.is_director() from public;
revoke all on function private.has_branch_role(uuid,text[]) from public;
revoke all on function private.can_manage_students(uuid) from public;
revoke all on function private.can_manage_finance(uuid) from public;
grant usage on schema private to authenticated;
grant execute on function private.is_director() to authenticated;
grant execute on function private.has_branch_role(uuid,text[]) to authenticated;
grant execute on function private.can_manage_students(uuid) to authenticated;
grant execute on function private.can_manage_finance(uuid) to authenticated;

-- RLS is enabled on every public application table.
do $$
declare t text;
begin
  foreach t in array array[
    'branches','profiles','branch_memberships','divisions','students',
    'parent_student_links','teachers','courses','classes','class_enrolments',
    'timetable_entries','attendance_records','attendance_correction_requests',
    'examinations','examination_marks','fee_structures','student_fee_accounts',
    'payments','teacher_class_rates','teacher_class_records','salary_statements',
    'notifications','approval_requests','audit_logs'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
    execute format('grant select on table public.%I to authenticated', t);
  end loop;
end $$;

grant insert, update on public.students, public.teachers, public.courses,
  public.classes, public.class_enrolments, public.timetable_entries,
  public.examinations, public.examination_marks, public.fee_structures,
  public.student_fee_accounts, public.teacher_class_rates,
  public.teacher_class_records, public.salary_statements,
  public.attendance_correction_requests, public.approval_requests
to authenticated;

grant insert on public.attendance_records, public.payments to authenticated;
grant update on public.notifications to authenticated;

create policy "branches visible to authorized users" on public.branches
for select to authenticated
using (private.is_director() or private.has_branch_role(id));

create policy "users read own profile or director reads all" on public.profiles
for select to authenticated
using (id = (select auth.uid()) or private.is_director());

create policy "memberships visible to self or director" on public.branch_memberships
for select to authenticated
using (user_id = (select auth.uid()) or private.is_director());

create policy "divisions visible within branch" on public.divisions
for select to authenticated
using (private.has_branch_role(branch_id));

create policy "students visible within branch or linked parent/student" on public.students
for select to authenticated
using (
  private.has_branch_role(branch_id)
  or linked_user_id = (select auth.uid())
  or exists (select 1 from public.parent_student_links l
    where l.student_id = students.id and l.parent_user_id = (select auth.uid())
      and l.is_verified)
);

create policy "authorized managers create students" on public.students
for insert to authenticated
with check (private.can_manage_students(branch_id));

create policy "authorized managers update students" on public.students
for update to authenticated
using (private.can_manage_students(branch_id))
with check (private.can_manage_students(branch_id));

create policy "parents read their verified child links" on public.parent_student_links
for select to authenticated
using (parent_user_id = (select auth.uid()) or private.is_director());

create policy "branch staff view teachers" on public.teachers
for select to authenticated
using (private.has_branch_role(branch_id));

create policy "managers maintain teachers" on public.teachers
for all to authenticated
using (private.can_manage_students(branch_id))
with check (private.can_manage_students(branch_id));

create policy "branch users view courses" on public.courses
for select to authenticated using (private.has_branch_role(branch_id));
create policy "managers maintain courses" on public.courses
for all to authenticated using (private.can_manage_students(branch_id))
with check (private.can_manage_students(branch_id));

create policy "branch users view classes" on public.classes
for select to authenticated using (private.has_branch_role(branch_id));
create policy "managers maintain classes" on public.classes
for all to authenticated using (private.can_manage_students(branch_id))
with check (private.can_manage_students(branch_id));

create policy "branch users view enrolments" on public.class_enrolments
for select to authenticated using (
  exists (select 1 from public.classes c where c.id = class_id and private.has_branch_role(c.branch_id))
);
create policy "managers maintain enrolments" on public.class_enrolments
for all to authenticated using (
  exists (select 1 from public.classes c where c.id = class_id and private.can_manage_students(c.branch_id))
) with check (
  exists (select 1 from public.classes c where c.id = class_id and private.can_manage_students(c.branch_id))
);

create policy "staff and enrolled families view timetable" on public.timetable_entries
for select to authenticated
using (
  private.has_branch_role(branch_id, array['branch_manager','teacher']::text[])
  or (status = 'published' and exists (
    select 1 from public.class_enrolments ce
    join public.students s on s.id = ce.student_id
    where ce.class_id = timetable_entries.class_id
      and (s.linked_user_id = (select auth.uid())
        or exists (select 1 from public.parent_student_links l
          where l.student_id = s.id and l.parent_user_id = (select auth.uid()) and l.is_verified))
  ))
);
create policy "managers maintain timetable" on public.timetable_entries
for all to authenticated using (private.can_manage_students(branch_id))
with check (private.can_manage_students(branch_id));

create policy "authorized staff and linked families view attendance" on public.attendance_records
for select to authenticated using (
  private.has_branch_role(branch_id, array['branch_manager','teacher']::text[])
  or exists (select 1 from public.students s where s.id = student_id
    and (s.linked_user_id = (select auth.uid())
      or exists (select 1 from public.parent_student_links l
        where l.student_id = s.id and l.parent_user_id = (select auth.uid()) and l.is_verified)))
);
create policy "teachers submit attendance" on public.attendance_records
for insert to authenticated
with check (
  marked_by = (select auth.uid())
  and private.has_branch_role(branch_id, array['teacher','branch_manager']::text[])
);
-- No UPDATE or DELETE policy: submitted attendance is immutable to client users.

create policy "teachers request attendance corrections" on public.attendance_correction_requests
for insert to authenticated
with check (
  requested_by = (select auth.uid())
  and private.has_branch_role(branch_id, array['teacher']::text[])
);
create policy "branch managers review corrections" on public.attendance_correction_requests
for update to authenticated
using (private.can_manage_students(branch_id))
with check (private.can_manage_students(branch_id));
create policy "requester and managers view corrections" on public.attendance_correction_requests
for select to authenticated
using (requested_by = (select auth.uid()) or private.can_manage_students(branch_id));

create policy "staff and enrolled learners view examinations" on public.examinations
for select to authenticated using (
  private.has_branch_role(branch_id, array['branch_manager','teacher']::text[])
  or (status = 'published' and exists (
    select 1 from public.classes c
    join public.class_enrolments ce on ce.class_id = c.id
    join public.students s on s.id = ce.student_id
    where c.branch_id = examinations.branch_id
      and (s.linked_user_id = (select auth.uid())
        or exists (select 1 from public.parent_student_links l
          where l.student_id = s.id and l.parent_user_id = (select auth.uid()) and l.is_verified))
  ))
);
create policy "managers maintain examinations" on public.examinations
for all to authenticated using (private.can_manage_students(branch_id))
with check (private.can_manage_students(branch_id));

create policy "staff and linked families view marks" on public.examination_marks
for select to authenticated using (
  exists (select 1 from public.examinations e where e.id = examination_id
    and private.has_branch_role(e.branch_id, array['branch_manager','teacher']::text[]))
  or exists (select 1 from public.students s
    where s.id = student_id and (
      s.linked_user_id = (select auth.uid())
      or exists (select 1 from public.parent_student_links l
        where l.student_id = s.id and l.parent_user_id = (select auth.uid()) and l.is_verified)
    ))
);
create policy "branch staff enter marks" on public.examination_marks
for insert to authenticated with check (
  entered_by = (select auth.uid()) and exists (
    select 1 from public.examinations e where e.id = examination_id
      and private.has_branch_role(e.branch_id, array['teacher','branch_manager']::text[])
  )
);
create policy "managers update marks" on public.examination_marks
for update to authenticated using (
  exists (select 1 from public.examinations e where e.id = examination_id
    and private.can_manage_students(e.branch_id))
) with check (
  exists (select 1 from public.examinations e where e.id = examination_id
    and private.can_manage_students(e.branch_id))
);

create policy "finance users view fee structures" on public.fee_structures
for select to authenticated using (private.can_manage_finance(branch_id)
  or private.has_branch_role(branch_id, array['branch_manager']::text[]));
create policy "finance users manage fee structures" on public.fee_structures
for all to authenticated using (private.can_manage_finance(branch_id))
with check (private.can_manage_finance(branch_id));

create policy "finance users view fee accounts" on public.student_fee_accounts
for select to authenticated using (private.can_manage_finance(branch_id)
  or exists (select 1 from public.students s where s.id = student_id
    and (exists (select 1 from public.parent_student_links l where l.student_id=s.id and l.parent_user_id=(select auth.uid()) and l.is_verified)
      or exists (select 1 from public.students s where s.id = student_fee_accounts.student_id and s.linked_user_id = (select auth.uid())))));
create policy "finance users create fee accounts" on public.student_fee_accounts
for insert to authenticated with check (private.can_manage_finance(branch_id));

create policy "finance users view payments" on public.payments
for select to authenticated using (private.can_manage_finance(branch_id));
create policy "finance users record payments" on public.payments
for insert to authenticated with check (
  recorded_by = (select auth.uid()) and private.can_manage_finance(branch_id)
);
-- No UPDATE or DELETE policy: payments are append-only; record reversals as new rows.

create policy "teachers and managers view salary rates" on public.teacher_class_rates
for select to authenticated using (private.has_branch_role(branch_id));
create policy "managers maintain salary rates" on public.teacher_class_rates
for all to authenticated using (private.can_manage_students(branch_id))
with check (private.can_manage_students(branch_id));

create policy "branch staff view teacher class records" on public.teacher_class_records
for select to authenticated using (private.has_branch_role(branch_id));
create policy "managers manage class records" on public.teacher_class_records
for all to authenticated using (private.can_manage_students(branch_id))
with check (private.can_manage_students(branch_id));

create policy "teachers see own salary and managers see branch salary" on public.salary_statements
for select to authenticated using (
  private.can_manage_students(branch_id)
  or exists (select 1 from public.teachers t where t.id = teacher_id and t.user_id = (select auth.uid()))
);
create policy "managers prepare salary statements" on public.salary_statements
for insert to authenticated with check (private.can_manage_students(branch_id));
create policy "managers review salary statements" on public.salary_statements
for update to authenticated using (private.can_manage_students(branch_id))
with check (private.can_manage_students(branch_id));

create policy "users view own notifications" on public.notifications
for select to authenticated using (recipient_user_id = (select auth.uid()));
create policy "users mark own notifications read" on public.notifications
for update to authenticated using (recipient_user_id = (select auth.uid()))
with check (recipient_user_id = (select auth.uid()));

create policy "users view own requests and managers view branch requests" on public.approval_requests
for select to authenticated using (
  requested_by = (select auth.uid()) or private.can_manage_students(branch_id)
);
create policy "branch users create approval requests" on public.approval_requests
for insert to authenticated with check (
  requested_by = (select auth.uid()) and private.has_branch_role(branch_id)
);
create policy "managers review approval requests" on public.approval_requests
for update to authenticated using (private.can_manage_students(branch_id))
with check (private.can_manage_students(branch_id));

create policy "director reads audit logs" on public.audit_logs
for select to authenticated using (private.is_director());

-- Audit trail is populated by a tightly-scoped trigger function, not by browser clients.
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
begin
  if TG_OP = 'DELETE' then
    row_data := to_jsonb(OLD);
  else
    row_data := to_jsonb(NEW);
  end if;
  branch_value := nullif(row_data->>'branch_id','')::uuid;
  record_value := coalesce(row_data->>'id', row_data->>'student_id', row_data->>'user_id');
  insert into public.audit_logs(actor_user_id, branch_id, action, table_name, record_id, old_data, new_data)
  values (
    (select auth.uid()), branch_value, TG_OP, TG_TABLE_NAME, record_value,
    case when TG_OP in ('UPDATE','DELETE') then to_jsonb(OLD) else null end,
    case when TG_OP in ('INSERT','UPDATE') then to_jsonb(NEW) else null end
  );
  if TG_OP = 'DELETE' then return OLD; end if;
  return NEW;
end;
$$;
revoke all on function private.capture_audit_log() from public;

create trigger audit_students after insert or update or delete on public.students
for each row execute function private.capture_audit_log();
create trigger audit_attendance_corrections after insert or update on public.attendance_correction_requests
for each row execute function private.capture_audit_log();
create trigger audit_fee_structures after insert or update on public.fee_structures
for each row execute function private.capture_audit_log();
create trigger audit_salary_statements after insert or update on public.salary_statements
for each row execute function private.capture_audit_log();
create trigger audit_approval_requests after insert or update on public.approval_requests
for each row execute function private.capture_audit_log();

-- Explicit API grants: tables remain protected by RLS. New Supabase projects may
-- require these grants to expose selected tables through the Data API.
grant usage on schema public to authenticated;
