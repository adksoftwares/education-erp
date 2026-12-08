-- Safe payment reversals and audit-ready receipt history.
do $$
declare
  v_duplicate record;
begin
  select reversal_of, count(*) as duplicate_count
    into v_duplicate
  from public.payments
  where reversal_of is not null
  group by reversal_of
  having count(*) > 1
  limit 1;

  if found then
    raise exception 'Payment % has % reversal records. Resolve these duplicates before applying the payment reversal migration.',
      v_duplicate.reversal_of, v_duplicate.duplicate_count;
  end if;
end;
$$;

create unique index if not exists payments_one_reversal_per_payment
  on public.payments (reversal_of)
  where reversal_of is not null;

create or replace function public.reverse_payment(
  p_payment_id uuid,
  p_notes text default null
) returns public.payments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_original public.payments;
  v_reversal public.payments;
  v_actor uuid := (select auth.uid());
begin
  if v_actor is null then
    raise exception 'Authentication is required to reverse a payment';
  end if;

  select * into v_original
  from public.payments
  where id = p_payment_id
  for update;

  if not found then
    raise exception 'The selected payment was not found';
  end if;
  if not private.can_manage_finance(v_original.branch_id) then
    raise exception 'You are not authorized to reverse payments for this institution';
  end if;
  if v_original.reversal_of is not null then
    raise exception 'A reversal record cannot itself be reversed';
  end if;
  if exists (select 1 from public.payments p where p.reversal_of = v_original.id) then
    raise exception 'This payment has already been reversed';
  end if;

  insert into public.payments (
    branch_id, student_id, fee_account_id, amount, currency,
    payment_method, recorded_by, reversal_of, notes
  ) values (
    v_original.branch_id, v_original.student_id, v_original.fee_account_id,
    v_original.amount, v_original.currency, v_original.payment_method,
    v_actor, v_original.id,
    concat('Reversal of ', v_original.receipt_number,
      case when nullif(btrim(p_notes), '') is null then '' else ' — ' || btrim(p_notes) end)
  )
  returning * into v_reversal;

  return v_reversal;
end;
$$;

revoke all on function public.reverse_payment(uuid,text) from public;
grant execute on function public.reverse_payment(uuid,text) to authenticated;

drop trigger if exists audit_payments on public.payments;
create trigger audit_payments
after insert on public.payments
for each row execute function private.capture_audit_log();
