-- Generate student fee accounts from an active institutional fee structure.
do $$
declare
  v_duplicate record;
begin
  select student_id, fee_structure_id, academic_period, count(*) as duplicate_count
    into v_duplicate
  from public.student_fee_accounts
  where fee_structure_id is not null and academic_period is not null
  group by student_id, fee_structure_id, academic_period
  having count(*) > 1
  limit 1;

  if found then
    raise exception 'Duplicate fee accounts exist for student %, fee structure %, period % (% rows). Resolve these duplicates before applying the fee generation migration.',
      v_duplicate.student_id, v_duplicate.fee_structure_id, v_duplicate.academic_period, v_duplicate.duplicate_count;
  end if;
end;
$$;

create unique index if not exists student_fee_accounts_structure_period_unique
  on public.student_fee_accounts (student_id, fee_structure_id, academic_period);

create or replace function public.apply_fee_structure_to_students(
  p_fee_structure_id uuid,
  p_due_date date,
  p_academic_period text
) returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_fee public.fee_structures;
  v_inserted integer;
  v_period text := nullif(btrim(p_academic_period), '');
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication is required to apply a fee structure';
  end if;
  if p_due_date is null or v_period is null then
    raise exception 'A due date and academic period are required';
  end if;

  select * into v_fee
  from public.fee_structures
  where id = p_fee_structure_id
  for share;

  if not found then
    raise exception 'The selected fee structure does not exist';
  end if;
  if not v_fee.is_active then
    raise exception 'The selected fee structure is inactive';
  end if;
  if not private.can_manage_finance(v_fee.branch_id) then
    raise exception 'You are not authorized to apply this institution fee structure';
  end if;
  if p_due_date < v_fee.effective_from
     or (v_fee.effective_to is not null and p_due_date > v_fee.effective_to) then
    raise exception 'The due date must fall within the fee structure effective dates';
  end if;

  insert into public.student_fee_accounts (
    branch_id, student_id, fee_structure_id, description, amount_due, due_date, academic_period
  )
  select
    s.branch_id, s.id, v_fee.id, v_fee.fee_name, v_fee.amount, p_due_date, v_period
  from public.students s
  where s.branch_id = v_fee.branch_id
    and s.status = 'active'
    and (v_fee.division_id is null or s.division_id = v_fee.division_id)
    and (
      v_fee.course_id is null
      or exists (
        select 1
        from public.class_enrolments ce
        join public.classes c on c.id = ce.class_id
        where ce.student_id = s.id
          and c.branch_id = v_fee.branch_id
          and c.course_id = v_fee.course_id
          and c.is_active
          and ce.enrolled_at <= p_due_date
          and (ce.ended_at is null or ce.ended_at >= p_due_date)
      )
    )
  on conflict (student_id, fee_structure_id, academic_period) do nothing;

  get diagnostics v_inserted = row_count;
  return v_inserted;
end;
$$;

revoke all on function public.apply_fee_structure_to_students(uuid,date,text) from public;
grant execute on function public.apply_fee_structure_to_students(uuid,date,text) to authenticated;

drop trigger if exists audit_fee_accounts on public.student_fee_accounts;
create trigger audit_fee_accounts
after insert on public.student_fee_accounts
for each row execute function private.capture_audit_log();
