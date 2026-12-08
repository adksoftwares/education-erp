-- Release marks already entered for an examination when the examination is published.
create or replace function private.publish_examination_marks()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'published'
     and (tg_op = 'INSERT' or old.status is distinct from new.status) then
    update public.examination_marks
       set published_at = coalesce(published_at, now())
     where examination_id = new.id
       and published_at is null;
  end if;
  return new;
end;
$$;

revoke all on function private.publish_examination_marks() from public;

drop trigger if exists publish_examination_marks on public.examinations;
create trigger publish_examination_marks
after insert or update of status on public.examinations
for each row execute function private.publish_examination_marks();
