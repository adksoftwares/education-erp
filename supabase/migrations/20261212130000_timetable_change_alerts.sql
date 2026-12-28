-- Notify both active institution managers and the Director whenever a published timetable
-- entry is edited or deleted by either role.
create or replace function private.notify_timetable_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.timetable_entries;
  v_action text;
  v_actor_name text;
  v_class_name text;
  v_day integer;
  v_day_name text;
  v_start time;
  v_title text;
  v_body text;
  v_days constant text[] := array['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
begin
  if tg_op = 'DELETE' then
    if old.status <> 'published' then
      return old;
    end if;
    v_row := old;
    v_action := 'deleted';
  else
    if old.class_id is not distinct from new.class_id
       and old.teacher_id is not distinct from new.teacher_id
       and old.subject is not distinct from new.subject
       and old.classroom is not distinct from new.classroom
       and old.recurrence_day_of_week is not distinct from new.recurrence_day_of_week
       and old.recurrence_start_time is not distinct from new.recurrence_start_time
       and old.recurrence_end_time is not distinct from new.recurrence_end_time
       and old.starts_at = new.starts_at
       and old.ends_at = new.ends_at
       and old.status = new.status then
      return new;
    end if;
    v_row := new;
    if old.status = 'published' and new.status = 'cancelled' then
      v_action := 'deleted';
    elsif new.status = 'published' then
      v_action := 'edited';
    else
      return new;
    end if;
  end if;

  select p.full_name into v_actor_name
  from public.profiles p
  where p.id = auth.uid();

  select c.name into v_class_name
  from public.classes c
  where c.id = v_row.class_id;

  v_day := coalesce(
    v_row.recurrence_day_of_week,
    extract(dow from (v_row.starts_at at time zone 'Asia/Colombo'))::integer
  );
  v_day_name := coalesce(v_days[v_day + 1], 'Scheduled day');
  v_start := coalesce(
    v_row.recurrence_start_time,
    (v_row.starts_at at time zone 'Asia/Colombo')::time
  );

  v_title := 'Timetable ' || v_action || ': ' || v_row.subject;
  v_body := coalesce(v_actor_name, 'Director / Manager') || ' ' || v_action || ' '
    || v_row.subject || ' (' || coalesce(v_class_name, 'Class') || ') on '
    || v_day_name || ' at ' || to_char(v_start, 'HH24:MI') || '.';

  -- Avoid duplicate alerts when a multi-hour class block updates or deletes consecutive rows together.
  if exists (
    select 1
    from public.notifications n
    where n.branch_id = v_row.branch_id
      and n.title = v_title
      and n.created_at >= now() - interval '3 seconds'
      and split_part(n.body, ' on ', 1) = split_part(v_body, ' on ', 1)
  ) then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  insert into public.notifications (branch_id, recipient_user_id, title, body)
  select distinct v_row.branch_id, recipients.user_id, v_title, v_body
  from (
    select m.user_id
    from public.branch_memberships m
    join public.profiles p on p.id = m.user_id
    where m.branch_id = v_row.branch_id
      and m.role = 'branch_manager'
      and m.is_active
      and p.is_active
    union
    select p.id as user_id
    from public.profiles p
    where p.system_role = 'director'
      and p.is_active
  ) recipients;

  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

revoke all on function private.notify_timetable_change() from public;

drop trigger if exists notify_timetable_change on public.timetable_entries;
create trigger notify_timetable_change
after update or delete on public.timetable_entries
for each row
execute function private.notify_timetable_change();
