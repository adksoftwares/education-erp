-- Revoke family-facing data access when a Student or Parent institution membership is inactive.
-- The original linked-student checks validated profile activity but did not validate the
-- corresponding branch membership. Fee-account RLS also had direct link checks that
-- bypassed both profile and membership activity.

create or replace function private.is_linked_student(p_student_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.students s
    where s.id = p_student_id
      and exists (
        select 1
        from public.profiles p
        where p.id = (select auth.uid())
          and p.is_active
      )
      and (
        (
          s.linked_user_id = (select auth.uid())
          and exists (
            select 1
            from public.branch_memberships m
            where m.user_id = (select auth.uid())
              and m.branch_id = s.branch_id
              and m.role = 'student'
              and m.is_active
          )
        )
        or exists (
          select 1
          from public.parent_student_links l
          join public.branch_memberships m
            on m.user_id = l.parent_user_id
           and m.branch_id = s.branch_id
           and m.role = 'parent'
           and m.is_active
          where l.student_id = s.id
            and l.parent_user_id = (select auth.uid())
            and l.is_verified
        )
      )
  );
$$;

revoke all on function private.is_linked_student(uuid) from public;
grant execute on function private.is_linked_student(uuid) to authenticated;

drop policy if exists "family and branch managers view parent links" on public.parent_student_links;
create policy "family and branch managers view parent links"
on public.parent_student_links
for select to authenticated
using (
  (
    parent_user_id = (select auth.uid())
    and exists (
      select 1
      from public.profiles p
      where p.id = parent_user_id
        and p.is_active
    )
    and exists (
      select 1
      from public.students s
      join public.branch_memberships m
        on m.user_id = parent_student_links.parent_user_id
       and m.branch_id = s.branch_id
       and m.role = 'parent'
       and m.is_active
      where s.id = parent_student_links.student_id
    )
  )
  or private.is_director()
  or exists (
    select 1
    from public.students s
    where s.id = parent_student_links.student_id
      and private.can_manage_students(s.branch_id)
  )
);

drop policy if exists "finance users view fee accounts" on public.student_fee_accounts;
create policy "finance users view fee accounts"
on public.student_fee_accounts
for select to authenticated
using (
  private.can_manage_finance(branch_id)
  or private.is_linked_student(student_id)
);
