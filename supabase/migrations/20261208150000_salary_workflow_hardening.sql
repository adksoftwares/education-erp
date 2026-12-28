-- Payroll integrity: prevent duplicate periods and enforce approval transitions in PostgreSQL.
alter table public.salary_statements add column if not exists reviewed_at timestamptz;

do $$
declare
  v_duplicate record;
begin
  select teacher_id, period_start, period_end, count(*) as duplicate_count
    into v_duplicate
  from public.salary_statements
  group by teacher_id, period_start, period_end
  having count(*) > 1
  limit 1;

  if found then
    raise exception 'Duplicate salary statements exist for teacher %, period % to % (% rows). Resolve these duplicates before applying payroll hardening.',
      v_duplicate.teacher_id, v_duplicate.period_start, v_duplicate.period_end, v_duplicate.duplicate_count;
  end if;
end;
$$;

create unique index if not exists salary_statements_teacher_period_unique
  on public.salary_statements (teacher_id, period_start, period_end);

-- Clients may update only workflow fields. Salary amounts and source-period fields are immutable.
revoke update on public.salary_statements from authenticated;
grant update (status, reviewed_by, reviewed_at, authorized_by)
  on public.salary_statements to authenticated;

create or replace function private.enforce_salary_statement_workflow()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.branch_id is distinct from old.branch_id
     or new.teacher_id is distinct from old.teacher_id
     or new.period_start is distinct from old.period_start
     or new.period_end is distinct from old.period_end
     or new.completed_classes is distinct from old.completed_classes
     or new.gross_amount is distinct from old.gross_amount then
    raise exception 'Payroll source details and calculated amounts are immutable after generation';
  end if;

  if old.status = 'draft' and new.status = 'manager_approved' then
    if not private.can_manage_students(old.branch_id)
       or new.reviewed_by is distinct from (select auth.uid())
       or new.reviewed_at is null
       or new.authorized_by is distinct from old.authorized_by then
      raise exception 'Only an authorized institution manager can approve a draft payroll statement';
    end if;
  elsif old.status = 'manager_approved' and new.status = 'director_authorized' then
    if not private.is_director()
       or new.authorized_by is distinct from (select auth.uid())
       or new.reviewed_by is distinct from old.reviewed_by
       or new.reviewed_at is distinct from old.reviewed_at then
      raise exception 'Only the Director can authorize a manager-approved payroll statement';
    end if;
  elsif old.status = 'director_authorized' and new.status = 'paid' then
    if not private.is_director()
       or new.reviewed_by is distinct from old.reviewed_by
       or new.reviewed_at is distinct from old.reviewed_at
       or new.authorized_by is distinct from old.authorized_by then
      raise exception 'Only the Director can mark an authorized payroll statement as paid';
    end if;
  else
    raise exception 'Invalid payroll status transition: % to %', old.status, new.status;
  end if;

  return new;
end;
$$;

revoke all on function private.enforce_salary_statement_workflow() from public;

drop trigger if exists enforce_salary_statement_workflow on public.salary_statements;
create trigger enforce_salary_statement_workflow
before update on public.salary_statements
for each row execute function private.enforce_salary_statement_workflow();
