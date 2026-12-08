-- Institution membership lifecycle controls.
revoke update on public.branch_memberships from authenticated;
grant update (is_active) on public.branch_memberships to authenticated;

drop policy if exists "authorized administrators update membership status" on public.branch_memberships;
create policy "authorized administrators update membership status"
on public.branch_memberships
for update to authenticated
using (private.can_manage_students(branch_id))
with check (private.can_manage_students(branch_id));

create or replace function private.guard_branch_membership_lifecycle()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.user_id is distinct from old.user_id
     or new.branch_id is distinct from old.branch_id
     or new.role is distinct from old.role then
    raise exception 'Membership identity, institution and role cannot be changed through access status controls';
  end if;

  if old.user_id = (select auth.uid()) then
    raise exception 'You cannot deactivate or reactivate your own institution access';
  end if;

  if not private.is_director()
     and old.role not in ('teacher', 'student', 'parent') then
    raise exception 'Branch Managers may manage only Teacher, Student and Parent access';
  end if;

  if old.role = 'branch_manager' and old.is_active and not new.is_active then
    -- Serialize manager deactivations per institution so concurrent changes cannot remove the last manager.
    perform 1 from public.branches where id = old.branch_id for update;
    if not exists (
      select 1 from public.branch_memberships other
      where other.branch_id = old.branch_id
        and other.role = 'branch_manager'
        and other.is_active
        and other.id <> old.id
    ) then
      raise exception 'The last active Branch Manager cannot be deactivated';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function private.guard_branch_membership_lifecycle() from public;

drop trigger if exists guard_branch_membership_lifecycle on public.branch_memberships;
create trigger guard_branch_membership_lifecycle
before update on public.branch_memberships
for each row execute function private.guard_branch_membership_lifecycle();

drop trigger if exists audit_branch_membership_lifecycle on public.branch_memberships;
create trigger audit_branch_membership_lifecycle
after update on public.branch_memberships
for each row execute function private.capture_audit_log();
