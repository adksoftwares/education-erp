-- Prevent timetable collisions at the database boundary and issue automatic,
-- institution-scoped payment receipt numbers.
create extension if not exists btree_gist with schema extensions;

-- Existing overlapping timetable rows must be resolved before these constraints
-- can be installed. Half-open ranges allow one lesson to start exactly when
-- another ends.
do $$
declare v_first uuid; v_second uuid;
begin
 select a.id,b.id into v_first,v_second
 from public.timetable_entries a
 join public.timetable_entries b on b.id>a.id
   and b.branch_id=a.branch_id and b.teacher_id=a.teacher_id
   and tstzrange(b.starts_at,b.ends_at,'[)') && tstzrange(a.starts_at,a.ends_at,'[)')
 where a.status<>'cancelled' and b.status<>'cancelled' limit 1;
 if found then
   raise exception 'Existing timetable conflict: teacher overlap between entries % and %. Resolve these entries before applying this migration.',v_first,v_second;
 end if;

 select a.id,b.id into v_first,v_second
 from public.timetable_entries a
 join public.timetable_entries b on b.id>a.id
   and b.branch_id=a.branch_id and b.class_id=a.class_id
   and tstzrange(b.starts_at,b.ends_at,'[)') && tstzrange(a.starts_at,a.ends_at,'[)')
 where a.status<>'cancelled' and b.status<>'cancelled' limit 1;
 if found then
   raise exception 'Existing timetable conflict: class overlap between entries % and %. Resolve these entries before applying this migration.',v_first,v_second;
 end if;

 select a.id,b.id into v_first,v_second
 from public.timetable_entries a
 join public.timetable_entries b on b.id>a.id
   and b.branch_id=a.branch_id
   and lower(btrim(b.classroom))=lower(btrim(a.classroom))
   and tstzrange(b.starts_at,b.ends_at,'[)') && tstzrange(a.starts_at,a.ends_at,'[)')
 where nullif(btrim(a.classroom),'') is not null
   and nullif(btrim(b.classroom),'') is not null
   and a.status<>'cancelled' and b.status<>'cancelled' limit 1;
 if found then
   raise exception 'Existing timetable conflict: classroom overlap between entries % and %. Resolve these entries before applying this migration.',v_first,v_second;
 end if;
end;
$$;

alter table public.timetable_entries
  add constraint timetable_teacher_no_overlap
  exclude using gist (
    branch_id with =,
    teacher_id with =,
    tstzrange(starts_at,ends_at,'[)') with &&
  ) where (status<>'cancelled');

alter table public.timetable_entries
  add constraint timetable_class_no_overlap
  exclude using gist (
    branch_id with =,
    class_id with =,
    tstzrange(starts_at,ends_at,'[)') with &&
  ) where (status<>'cancelled');

alter table public.timetable_entries
  add constraint timetable_classroom_no_overlap
  exclude using gist (
    branch_id with =,
    (lower(btrim(classroom))) with =,
    tstzrange(starts_at,ends_at,'[)') with &&
  ) where (status<>'cancelled' and classroom is not null and btrim(classroom)<>'');
  
create index if not exists timetable_branch_starts_idx
  on public.timetable_entries(branch_id,starts_at);

-- Human-readable conflict checks complement the exclusion constraints.
-- The exclusion constraints remain the final concurrency-safe protection.
create or replace function private.check_timetable_conflicts()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
begin
 if new.status='cancelled' then return new; end if;

 if exists (
   select 1 from public.timetable_entries t
   where t.id is distinct from new.id
     and t.branch_id=new.branch_id and t.teacher_id=new.teacher_id
     and t.status<>'cancelled'
     and tstzrange(t.starts_at,t.ends_at,'[)') && tstzrange(new.starts_at,new.ends_at,'[)')
 ) then
   raise exception 'This teacher already has another class during the selected time.';
 end if;

 if exists (
   select 1 from public.timetable_entries t
   where t.id is distinct from new.id
     and t.branch_id=new.branch_id and t.class_id=new.class_id
     and t.status<>'cancelled'
     and tstzrange(t.starts_at,t.ends_at,'[)') && tstzrange(new.starts_at,new.ends_at,'[)')
 ) then
   raise exception 'This class already has another timetable entry during the selected time.';
 end if;

 if nullif(btrim(new.classroom),'') is not null and exists (
   select 1 from public.timetable_entries t
   where t.id is distinct from new.id
     and t.branch_id=new.branch_id
     and lower(btrim(t.classroom))=lower(btrim(new.classroom))
     and t.status<>'cancelled'
     and tstzrange(t.starts_at,t.ends_at,'[)') && tstzrange(new.starts_at,new.ends_at,'[)')
 ) then
   raise exception 'This classroom is already booked during the selected time.';
 end if;
 return new;
end;
$$;
revoke all on function private.check_timetable_conflicts() from public;

drop trigger if exists check_timetable_conflicts on public.timetable_entries;
create trigger check_timetable_conflicts
before insert or update of branch_id,class_id,teacher_id,classroom,starts_at,ends_at,status
on public.timetable_entries
for each row execute function private.check_timetable_conflicts();

-- Receipt counters are private and transactional. Unlike nextval(), the row
-- update rolls back with a failed payment insert, and concurrent inserts for
-- the same institution/year are serialized by the primary-key row lock.
create table if not exists private.payment_receipt_counters (
  branch_id uuid not null references public.branches(id) on delete cascade,
  receipt_year integer not null,
  last_number bigint not null default 0 check (last_number>=0),
  primary key(branch_id,receipt_year)
);
revoke all on private.payment_receipt_counters from public,anon,authenticated;

-- Continue existing receipt series if the database already contains receipts
-- in the generated BRANCHCODE-YYYY-000001 format.
insert into private.payment_receipt_counters(branch_id,receipt_year,last_number)
select p.branch_id,
       substring(p.receipt_number from '^[A-Z0-9]+-([0-9]{4})-')::integer,
       max(substring(p.receipt_number from '-([0-9]{6})$')::bigint)
from public.payments p
where p.receipt_number ~ '^[A-Z0-9]+-[0-9]{4}-[0-9]{6}$'
group by p.branch_id,substring(p.receipt_number from '^[A-Z0-9]+-([0-9]{4})-')::integer
on conflict(branch_id,receipt_year) do update
set last_number=greatest(private.payment_receipt_counters.last_number,excluded.last_number);

create or replace function private.assign_payment_receipt_number()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
declare
 v_branch_code text;
 v_year integer;
 v_next bigint;
begin
 select b.code into v_branch_code
 from public.branches b
 where b.id=new.branch_id and b.is_active;
 if v_branch_code is null then
   raise exception 'A valid active institution is required to issue a receipt.';
 end if;

 v_year:=extract(year from (coalesce(new.paid_at,now()) at time zone 'Asia/Colombo'))::integer;

 insert into private.payment_receipt_counters as counter(branch_id,receipt_year,last_number)
 values(new.branch_id,v_year,1)
 on conflict(branch_id,receipt_year) do update
 set last_number=counter.last_number+1
 returning last_number into v_next;

 new.receipt_number:=upper(v_branch_code)||'-'||v_year::text||'-'||lpad(v_next::text,6,'0');
 return new;
end;
$$;
revoke all on function private.assign_payment_receipt_number() from public;

drop trigger if exists assign_payment_receipt_number on public.payments;
create trigger assign_payment_receipt_number
before insert on public.payments
for each row execute function private.assign_payment_receipt_number();

comment on constraint timetable_teacher_no_overlap on public.timetable_entries is
 'Prevents overlapping non-cancelled sessions for the same teacher in an institution.';
comment on constraint timetable_class_no_overlap on public.timetable_entries is
 'Prevents overlapping non-cancelled sessions for the same class.';
comment on constraint timetable_classroom_no_overlap on public.timetable_entries is
 'Prevents overlapping non-cancelled sessions in the same classroom.';
comment on table private.payment_receipt_counters is
 'Private transactional counters for automatic institution/year payment receipt numbers.';
