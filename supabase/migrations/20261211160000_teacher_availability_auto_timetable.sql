-- Teacher-owned weekly availability and institution-scoped automatic timetable publishing.
create table public.teacher_availability_slots (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id) on delete cascade,
  teacher_id uuid not null references public.teachers(id) on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),
  slot_start time not null,
  slot_end time not null,
  is_available boolean not null default true,
  updated_at timestamptz not null default now(),
  check (slot_start >= time '09:00' and slot_start < time '18:00'),
  check (extract(minute from slot_start)=0 and extract(second from slot_start)=0),
  check (slot_end = slot_start + interval '1 hour'),
  unique (teacher_id, weekday, slot_start)
);
alter table public.timetable_entries
  add column recurrence_day_of_week smallint check (recurrence_day_of_week between 0 and 6),
  add column recurrence_start_time time,
  add column recurrence_end_time time,
  add column effective_from date,
  add column effective_until date,
  add constraint timetable_recurrence_fields_complete check (
    (recurrence_day_of_week is null and recurrence_start_time is null and recurrence_end_time is null)
    or (recurrence_day_of_week is not null and recurrence_start_time is not null and recurrence_end_time is not null
      and recurrence_start_time >= time '09:00' and recurrence_start_time < time '18:00'
      and extract(minute from recurrence_start_time)=0 and extract(second from recurrence_start_time)=0
      and recurrence_end_time = recurrence_start_time + interval '1 hour'
      and (effective_until is null or effective_from is null or effective_until >= effective_from))
  );

create unique index timetable_recurring_teacher_slot_unique
  on public.timetable_entries(branch_id,teacher_id,recurrence_day_of_week,recurrence_start_time)
  where recurrence_day_of_week is not null and status<>'cancelled';
create unique index timetable_recurring_class_slot_unique
  on public.timetable_entries(branch_id,class_id,recurrence_day_of_week,recurrence_start_time)
  where recurrence_day_of_week is not null and status<>'cancelled';
create unique index timetable_recurring_room_slot_unique
  on public.timetable_entries(branch_id,(lower(btrim(classroom))),recurrence_day_of_week,recurrence_start_time)
  where recurrence_day_of_week is not null and status<>'cancelled' and classroom is not null and btrim(classroom)<>'';

create index teacher_availability_branch_day_idx
  on public.teacher_availability_slots(branch_id,weekday,slot_start)
  where is_available;
alter table public.teacher_availability_slots enable row level security;
revoke all on public.teacher_availability_slots from anon, authenticated;
grant select, insert, update on public.teacher_availability_slots to authenticated;

create policy "teachers manage their own weekly availability"
on public.teacher_availability_slots for all to authenticated
using (
  exists (
    select 1 from public.teachers t
    join public.branch_memberships m on m.user_id=t.user_id and m.branch_id=t.branch_id
    join public.profiles p on p.id=t.user_id
    where t.id=teacher_availability_slots.teacher_id and t.branch_id=teacher_availability_slots.branch_id
      and t.user_id=(select auth.uid()) and t.employment_status='active'
      and m.role='teacher' and m.is_active and p.is_active
  )
)
with check (
  exists (
    select 1 from public.teachers t
    join public.branch_memberships m on m.user_id=t.user_id and m.branch_id=t.branch_id
    join public.profiles p on p.id=t.user_id
    where t.id=teacher_availability_slots.teacher_id and t.branch_id=teacher_availability_slots.branch_id
      and t.user_id=(select auth.uid()) and t.employment_status='active'
      and m.role='teacher' and m.is_active and p.is_active
  )
);

create policy "institution managers view teacher availability"
on public.teacher_availability_slots for select to authenticated
using (private.can_manage_students(branch_id));

-- Timetable rows are visible to the assigned teacher, branch manager, and
-- students/parents who are enrolled in the relevant class.
drop policy if exists "assigned teachers and enrolled families view timetable" on public.timetable_entries;
drop policy if exists "staff and enrolled families view timetable" on public.timetable_entries;
create policy "own teacher and enrolled learner timetable visibility"
on public.timetable_entries for select to authenticated using (
  private.can_manage_students(branch_id)
  or exists (
    select 1 from public.teachers t
    join public.branch_memberships m on m.user_id=t.user_id and m.branch_id=t.branch_id
    join public.profiles p on p.id=t.user_id
    where t.id=teacher_id and t.branch_id=timetable_entries.branch_id
      and t.user_id=(select auth.uid()) and t.employment_status='active'
      and m.role='teacher' and m.is_active and p.is_active
  )
  or private.is_assigned_teacher(branch_id,class_id)
  or (status='published' and private.is_enrolled_student(class_id))
);

drop policy if exists "managers maintain timetable" on public.timetable_entries;
create policy "institution managers maintain timetable"
on public.timetable_entries for all to authenticated
using (private.can_manage_students(branch_id))
with check (private.can_manage_students(branch_id));

-- Atomic timetable publication: every requested one-hour lesson must match a
-- teacher's declared free slot and all existing exclusion constraints.
create or replace function public.publish_generated_timetable(
  p_branch_id uuid,
  p_entries jsonb
) returns setof public.timetable_entries
language plpgsql
security invoker
set search_path=''
as $$
declare v_item jsonb; v_start timestamptz; v_end timestamptz;
        v_teacher uuid; v_class uuid; v_subject text; v_room text;
        v_day integer; v_slot time; v_inserted public.timetable_entries;
begin
  if auth.uid() is null or not private.can_manage_students(p_branch_id) then
    raise exception 'Only this institution manager or the Director can publish its timetable.';
  end if;
  if jsonb_typeof(p_entries) <> 'array' or jsonb_array_length(p_entries)=0 then
    raise exception 'Add at least one timetable lesson before publishing.';
  end if;
  for v_item in select value from jsonb_array_elements(p_entries)
  loop
    if (v_item->>'branch_id')::uuid <> p_branch_id then
      raise exception 'All lessons must belong to the selected institution.';
    end if;
    v_teacher := (v_item->>'teacher_id')::uuid;
    v_class := (v_item->>'class_id')::uuid;
    v_subject := nullif(btrim(v_item->>'subject'),'');
    v_room := nullif(btrim(v_item->>'classroom'),'');
    v_start := (v_item->>'starts_at')::timestamptz;
    v_end := (v_item->>'ends_at')::timestamptz;
    if v_subject is null or v_end-v_start <> interval '1 hour'
       or (v_start at time zone 'Asia/Colombo')::time < time '09:00'
       or (v_start at time zone 'Asia/Colombo')::time >= time '18:00'
       or (v_end at time zone 'Asia/Colombo')::time > time '18:00' then
      raise exception 'Each lesson must be exactly one hour and fit within 09:00–18:00 Sri Lanka time.';
    end if;
    v_day := extract(dow from (v_start at time zone 'Asia/Colombo'))::integer;
    v_slot := (v_start at time zone 'Asia/Colombo')::time;
    if not exists (
      select 1 from public.teacher_availability_slots a
      where a.branch_id=p_branch_id and a.teacher_id=v_teacher
        and a.weekday=v_day and a.slot_start=v_slot and a.is_available
    ) then
      raise exception 'A selected teacher is not marked free for one of the proposed slots.';
    end if;
    if not exists(select 1 from public.teachers t where t.id=v_teacher and t.branch_id=p_branch_id and t.employment_status='active')
       or not exists(select 1 from public.classes c where c.id=v_class and c.branch_id=p_branch_id and c.is_active) then
      raise exception 'Select an active teacher and class from this institution only.';
    end if;
    -- Keep class-level teacher permissions in sync with the published timetable.
    insert into public.teacher_class_assignments(branch_id,teacher_id,class_id,subject,assigned_by,is_active)
    values(p_branch_id,v_teacher,v_class,v_subject,auth.uid(),true)
    on conflict (teacher_id,class_id,subject) do update set is_active=true;

    insert into public.timetable_entries(branch_id,class_id,teacher_id,subject,classroom,starts_at,ends_at,status,created_by,recurrence_day_of_week,recurrence_start_time,recurrence_end_time,effective_from,effective_until)
    values(p_branch_id,v_class,v_teacher,v_subject,v_room,v_start,v_end,'published',auth.uid(),v_day,v_slot,v_slot+interval '1 hour',(v_start at time zone 'Asia/Colombo')::date,null)
    returning * into v_inserted;
    return next v_inserted;
  end loop;
  return;
end;
$$;
revoke all on function public.publish_generated_timetable(uuid,jsonb) from public,anon;
grant execute on function public.publish_generated_timetable(uuid,jsonb) to authenticated;

comment on table public.teacher_availability_slots is
  'Teacher-managed recurring weekly free hours; weekday 0=Sunday, slots are one hour from 09:00 to 18:00 Asia/Colombo.';
comment on function public.publish_generated_timetable(uuid,jsonb) is
  'Atomically publishes a generated weekly timetable after institution, teacher availability and schedule-conflict checks.';
