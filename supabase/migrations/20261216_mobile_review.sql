-- Keep older app versions and direct updates subject to the same approval rules.
create or replace function public.guard_reviewed_shift()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'approved' and (
    new.clock_out_at is null or new.clock_out_at <= new.clock_in_at or new.clock_out_at > now()
    or exists (select from public.time_breaks b where b.time_entry_id=new.id and
      (b.break_end_at is null or b.break_start_at < new.clock_in_at or
       b.break_end_at > new.clock_out_at or b.break_end_at < b.break_start_at))
    or exists (select from public.correction_requests c where c.time_entry_id=new.id and c.status='open')
  ) then
    raise exception 'Finish the shift and resolve breaks and corrections before approval';
  end if;
  return new;
end $$;
revoke all on function public.guard_reviewed_shift() from public,anon,authenticated;
create trigger validate_reviewed_shift before insert or update of status,clock_in_at,clock_out_at
on public.time_entries for each row execute function public.guard_reviewed_shift();

-- Check the displayed snapshot under a row lock before approving a group.
create or replace function public.approve_reviewed_shifts(p_entries jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  item jsonb;
  r public.time_entries;
  worker uuid;
begin
  if not public.is_approver() then raise exception 'Approver required'; end if;
  if coalesce(jsonb_array_length(p_entries),0) not between 1 and 100 then raise exception 'Invalid selection'; end if;
  for item in select value from jsonb_array_elements(p_entries) order by value->>'id' loop
    select * into strict r from public.time_entries where id=(item->>'id')::uuid for update;
    worker := coalesce(worker,r.employee_id);
    if r.employee_id <> worker or r.status <> 'pending' or r.clock_out_at is null
      or r.employee_id is distinct from (item->>'employee_id')::uuid
      or r.job_id is distinct from (item->>'job_id')::uuid
      or r.clock_in_at is distinct from (item->>'clock_in_at')::timestamptz
      or r.clock_out_at is distinct from (item->>'clock_out_at')::timestamptz
      or (select coalesce(jsonb_agg(to_jsonb(b) order by b.id),'[]'::jsonb)
          from public.time_breaks b where b.time_entry_id=r.id) is distinct from item->'time_breaks'
    then raise exception 'Shift changed. Refresh and review again.'; end if;
    perform public.approve_time_entry(r.id);
  end loop;
end $$;
revoke all on function public.approve_reviewed_shifts(jsonb) from public,anon;
grant execute on function public.approve_reviewed_shifts(jsonb) to authenticated;

create or replace function public.correct_reviewed_shift(p_id uuid,p_start text,p_end text,
  p_before_in timestamptz,p_before_out timestamptz,p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.time_entries;
  changed public.time_entries;
  a timestamptz;
  z timestamptz;
begin
  if not public.is_approver() then raise exception 'Approver required'; end if;
  if length(trim(coalesce(p_reason,''))) < 3 then raise exception 'Enter a reason'; end if;
  select * into strict r from public.time_entries where id=p_id for update;
  if r.status='approved' or r.qbo_time_activity_id is not null or
     r.clock_in_at is distinct from p_before_in or r.clock_out_at is distinct from p_before_out
  then raise exception 'Locked or changed entry. Refresh before editing.'; end if;
  -- Blank input preserves the original instant, including fractional seconds.
  a := coalesce(nullif(p_start,'')::timestamp at time zone 'America/New_York',r.clock_in_at);
  z := coalesce(nullif(p_end,'')::timestamp at time zone 'America/New_York',r.clock_out_at);
  if z is null or z<=a or z>now() or (a=r.clock_in_at and z=r.clock_out_at)
    or (nullif(p_start,'') is not null and (a at time zone 'America/New_York')<>p_start::timestamp)
    or (nullif(p_end,'') is not null and (z at time zone 'America/New_York')<>p_end::timestamp)
  then raise exception 'Check Eastern times and make a change before saving'; end if;
  if exists (select from public.time_breaks b where b.time_entry_id=p_id and
    (b.break_end_at is null or b.break_start_at<a or b.break_end_at>z))
  then raise exception 'Breaks must be closed and within the shift'; end if;
  if exists (select from public.time_entries t where t.employee_id=r.employee_id and
    t.id<>p_id and t.clock_in_at<z and coalesce(t.clock_out_at,now())>a)
  then raise exception 'Overlaps another shift'; end if;
  update public.time_entries set clock_in_at=a,clock_out_at=z,work_date=(a at time zone 'America/New_York')::date,
    status='pending' where id=p_id returning * into changed;
  insert into public.audit_log(table_name,record_id,actor_id,action,reason,before_json,after_json)
    values('time_entries',p_id,auth.uid(),'approver_edit',trim(p_reason),to_jsonb(r),to_jsonb(changed));
end $$;
revoke all on function public.correct_reviewed_shift(uuid,text,text,timestamptz,timestamptz,text) from public,anon;
grant execute on function public.correct_reviewed_shift(uuid,text,text,timestamptz,timestamptz,text) to authenticated;
