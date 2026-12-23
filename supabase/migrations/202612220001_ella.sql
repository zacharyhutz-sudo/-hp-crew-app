-- Only the two RPCs below are exposed. Neither the raw key nor a service key is sent to Ella by the app backend.
create schema hp_ella;
revoke all on schema hp_ella from public, anon, authenticated, service_role;
create table hp_ella.settings (
 singleton boolean primary key default true check(singleton),
 mode text not null default 'off' check(mode in ('off','read','review','write')),
 key_hash text, last_seen timestamptz, last_write timestamptz, issued timestamptz,
 revision int not null default 0
);
insert into hp_ella.settings default values;
create table hp_ella.events (
 id uuid primary key default gen_random_uuid(), at_time timestamptz not null default now(),
 state text not null, changes jsonb not null default '[]', actor uuid, decided timestamptz,
 request_id text unique, payload_hash text
);
create index ella_recent on hp_ella.events(at_time desc);
alter table hp_ella.settings enable row level security;
alter table hp_ella.events enable row level security;
revoke all on all tables in schema hp_ella from public,anon,authenticated,service_role;

create function hp_ella.version_of(item jsonb) returns text language sql immutable strict
set search_path='' as $$
 select encode(sha256(convert_to(item::text,'UTF8')),'hex')
$$;

-- An unknown time occupies the day. Never guess whether two free-text shifts fit.
create function hp_ella.clock_time(v text) returns time language plpgsql immutable
set search_path='' as $$
begin
 if trim(v) ~* '^([0-9]|[01][0-9]|2[0-3]):[0-5][0-9] *(am|pm)?$' then return v::time; end if;
 return null;
exception when invalid_datetime_format or datetime_field_overflow then return null;
end $$;

-- Atomic compare-and-swap, including the prior acknowledgement and notes.
-- The table lock also covers concurrent inserts made by the original schedule board.
create function hp_ella.apply_batch(items jsonb, reversing boolean) returns void
language plpgsql set search_path='' as $$
declare
 c jsonb; old_item jsonb; new_item jsonb; current_item jsonb;
 a public.assignments; b public.assignments; start_at time; finish_at time;
begin
 lock table public.assignments in share row exclusive mode;
 for c in select value from jsonb_array_elements(items) with ordinality as x(value,pos) order by case when reversing then -pos else pos end loop
  old_item:=nullif(c->(case when reversing then 'after' else 'before' end),'null'::jsonb);
  new_item:=nullif(c->(case when reversing then 'before' else 'after' end),'null'::jsonb);
  select to_jsonb(t) into current_item from public.assignments t where t.id=(coalesce(old_item,new_item)->>'id')::uuid;
  if current_item is distinct from old_item then raise exception 'Schedule changed. Refresh and try again.'; end if;
  if least((old_item->>'work_date')::date,(new_item->>'work_date')::date)<(now() at time zone 'America/New_York')::date
    then raise exception 'Past shifts are locked.'; end if;
  if new_item is null then
   delete from public.assignments where id=(old_item->>'id')::uuid;
   continue;
  end if;
  a:=jsonb_populate_record(null::public.assignments,new_item);
  perform 1 from public.profiles where id=a.employee_id and is_active and role='employee' for share;
  if not found then raise exception 'Choose an active employee.'; end if;
  perform 1 from public.jobs where id=a.job_id and status='active' for share;
  if not found then raise exception 'Choose an active job.'; end if;
  start_at:=hp_ella.clock_time(a.start_time); finish_at:=hp_ella.clock_time(a.end_time);
  for b in select * from public.assignments where employee_id=a.employee_id and work_date=a.work_date and id<>a.id loop
   if b.job_id=a.job_id then raise exception 'Duplicate assignment.'; end if;
   if start_at is null or finish_at is null or start_at>=finish_at or
    hp_ella.clock_time(b.start_time) is null or hp_ella.clock_time(b.end_time) is null or
    hp_ella.clock_time(b.start_time)>=hp_ella.clock_time(b.end_time) or
    (start_at<hp_ella.clock_time(b.end_time) and finish_at>hp_ella.clock_time(b.start_time))
   then raise exception 'Schedule conflict or incomplete times. Check the board.'; end if;
  end loop;
  if old_item is null then
   insert into public.assignments select a.*;
  else
   update public.assignments set employee_id=a.employee_id,job_id=a.job_id,work_date=a.work_date,
    start_time=a.start_time,end_time=a.end_time,notes=a.notes,acknowledged_at=a.acknowledged_at where id=a.id;
  end if;
 end loop;
end $$;

create function public.hp_ella_admin(action text, args jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' set timezone='UTC' set lock_timeout='3s' as $$
declare s hp_ella.settings; e hp_ella.events; actor_id uuid:=auth.uid(); result jsonb;
begin
 if actor_id is null or public.is_approver() is not true then raise exception 'Approver required.'; end if;
 select * into strict s from hp_ella.settings for update;
 if action in ('issue','revoke','mode') then
  if (args->>'revision')::int is distinct from s.revision then raise exception 'Settings changed. Refresh first.'; end if;
  if action='issue' then
   if coalesce(args->>'hash','') !~ '^[0-9a-f]{64}$' then raise exception 'Invalid key.'; end if;
   update hp_ella.settings set key_hash=args->>'hash',issued=now(),last_seen=null,mode='off',revision=revision+1;
  elsif action='revoke' then
   update hp_ella.settings set key_hash=null,issued=null,last_seen=null,mode='off',revision=revision+1;
  else
   if s.key_hash is null then raise exception 'Generate a key first.'; end if;
   update hp_ella.settings set mode=args->>'mode',revision=revision+1;
  end if;
  update hp_ella.events set state='cancelled',actor=actor_id,decided=now() where state='pending';
  insert into hp_ella.events(state,actor) values(case when action='mode' then 'mode: '||(args->>'mode') else action end,actor_id);
 elsif action in ('approve','reject','undo') then
  select * into e from hp_ella.events where id=(args->>'id')::uuid for update;
  if not found then raise exception 'Unknown request.'; end if;
  if action='undo' then
   if e.state<>'applied' then raise exception 'Only applied changes can be undone.'; end if;
   perform hp_ella.apply_batch(e.changes,true);
   update hp_ella.events set state='undone' where id=e.id;
   insert into hp_ella.events(state,actor,changes) values('undo '||e.id,actor_id,e.changes);
  else
   if e.state<>'pending' then raise exception 'Already resolved.'; end if;
   if action='approve' then
    if s.mode not in ('review','write') or e.at_time<now()-interval '24 hours' then raise exception 'Request expired or access paused.'; end if;
    perform hp_ella.apply_batch(e.changes,false);
   end if;
   update hp_ella.events set state=case when action='approve' then 'applied' else 'rejected' end,actor=actor_id,decided=now() where id=e.id;
  end if;
 elsif action is distinct from 'status' then raise exception 'Unknown action.'; end if;
 select * into s from hp_ella.settings;
 select jsonb_build_object('mode',s.mode,'issued',s.issued,'last_seen',s.last_seen,'revision',s.revision,
  'events',coalesce((select jsonb_agg(to_jsonb(r)) from (
   select t.id,t.state,t.at_time,t.changes,t.decided,p.full_name as actor_name
   from hp_ella.events t left join public.profiles p on p.id=t.actor
   order by (t.state='pending') desc,t.at_time desc,t.id
   limit 30 offset greatest(0,coalesce((args->>'offset')::int,0))) r),'[]'),
  'crew',(select jsonb_object_agg(id,full_name) from public.profiles),
  'jobs',(select jsonb_object_agg(id,concat_ws(' · ',job_number,title)) from public.jobs)) into result;
 return result;
end $$;
revoke all on function public.hp_ella_admin(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.hp_ella_admin(text,jsonb) to authenticated;

-- Called only from the Edge Function. No user-controlled SQL, table or column names.
create function public.hp_ella_api(digest_hex text, body jsonb) returns jsonb
language plpgsql security definer set search_path='' set timezone='UTC' set lock_timeout='3s' as $$
declare
 s hp_ella.settings; e hp_ella.events; today date:=(now() at time zone 'America/New_York')::date;
 d1 date; d2 date; result jsonb; c jsonb; prev jsonb; target jsonb; batch jsonb:='[]';
 a public.assignments; pending boolean; rid text; checksum text; op text;
begin
 select * into strict s from hp_ella.settings for update;
 if s.mode='off' or digest_hex is null or digest_hex is distinct from s.key_hash then raise exception 'Access denied.'; end if;
 update hp_ella.settings set last_seen=now();
 if body->>'action'='read' then
  d1:=coalesce((body->>'from')::date,today); d2:=coalesce((body->>'to')::date,d1+6);
  if d2<d1 or d2-d1>30 or d1<today-90 or d2>today+366 then raise exception 'Invalid date range.'; end if;
  select jsonb_build_object('mode',s.mode,'today',today,'from',d1,'to',d2,'timezone','America/New_York',
   'crew',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',full_name) order by full_name)
    from public.profiles where is_active and role='employee'),'[]'),
   'jobs',coalesce((select jsonb_agg(jsonb_build_object('id',id,'number',job_number,'title',title,'address',address) order by job_number)
    from public.jobs where status='active'),'[]'),
   'assignments',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'employee_id',employee_id,'job_id',job_id,
    'work_date',work_date,'start_time',start_time,'end_time',end_time,'notes',notes,'version',hp_ella.version_of(to_jsonb(t)))
    order by work_date,start_time) from public.assignments t where work_date between d1 and d2
    and exists(select 1 from public.profiles p where p.id=t.employee_id and p.is_active and p.role='employee')
    and exists(select 1 from public.jobs j where j.id=t.job_id and j.status='active')),'[]')) into result;
  return result;
 end if;
 if body->>'action' is distinct from 'change' or s.mode not in ('review','write') then raise exception 'Write access disabled.'; end if;
 rid:=body->>'request_id'; checksum:=hp_ella.version_of(body);
 if coalesce(rid,'') !~ '^[a-zA-Z0-9_-]{12,128}$' or jsonb_typeof(body->'changes') is distinct from 'array'
  or jsonb_array_length(body->'changes') not between 1 and 25 then raise exception 'Invalid change request.'; end if;
 select * into e from hp_ella.events where request_id=rid;
 if found then
  if e.payload_hash<>checksum then raise exception 'Request ID already used.'; end if;
  return jsonb_build_object('status',e.state,'id',e.id);
 end if;
 update hp_ella.events set state='expired',decided=now() where state='pending' and at_time<now()-interval '24 hours';
 if (select count(*) from hp_ella.events where state='pending')>=50 then raise exception 'Review pending requests first.'; end if;
 pending:=s.mode='review' or jsonb_array_length(body->'changes')>1 or coalesce(s.last_write>now()-interval '60 seconds',false);
 lock table public.assignments in share row exclusive mode;
 for c in select value from jsonb_array_elements(body->'changes') loop
  op:=c->>'op'; prev:=null; target:=null; a:=null;
  if jsonb_typeof(c)<>'object' or c-array['op','id','version','work_date','start_time','end_time','job_id','employee_id','notes']<>'{}'::jsonb
   then raise exception 'Invalid fields.'; end if;
  if op='create' then
   if c ?| array['id','version'] then raise exception 'Invalid create.'; end if;
   a.id:=gen_random_uuid(); a.created_at:=now();
  elsif op in ('edit','remove') then
   select * into a from public.assignments where id=(c->>'id')::uuid;
   prev:=to_jsonb(a);
   if a.id is null or a.work_date<today or hp_ella.version_of(prev) is distinct from (c->>'version')
    or not exists(select 1 from public.profiles where id=a.employee_id and role='employee' and is_active)
    or not exists(select 1 from public.jobs where id=a.job_id and status='active')
    then raise exception 'Refresh the schedule before editing.'; end if;
  else raise exception 'Unknown operation.'; end if;
  if op='remove' then
   pending:=true;
   if c-array['id','version','op']<>'{}'::jsonb then raise exception 'Invalid removal.'; end if;
  else
   a:=jsonb_populate_record(a,c-array['op','id','version']);
   if a.work_date is null or a.work_date not between today and today+366 or length(a.notes)>1000
    or (c ? 'work_date' and coalesce(c->>'work_date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
    or (c ? 'notes' and jsonb_typeof(c->'notes') not in ('string','null'))
    or (a.start_time is not null and hp_ella.clock_time(a.start_time) is null)
    or (a.end_time is not null and hp_ella.clock_time(a.end_time) is null)
    or hp_ella.clock_time(a.start_time)>=hp_ella.clock_time(a.end_time)
    or (a.end_time is not null and a.start_time is null)
    then raise exception 'Check dates, times and notes.'; end if;
   if not exists(select 1 from public.profiles where id=a.employee_id and role='employee' and is_active)
    or not exists(select 1 from public.jobs where id=a.job_id and status='active')
    then raise exception 'Choose an active job and employee.'; end if;
   if op='edit' and to_jsonb(a)=prev then raise exception 'No change.'; end if;
   if a.acknowledged_at is not null or (op='edit' and a.employee_id<>(prev->>'employee_id')::uuid) then pending:=true; end if;
   a.acknowledged_at:=null;
   target:=to_jsonb(a);
  end if;
  batch:=batch||jsonb_build_array(jsonb_build_object('before',prev,'after',target));
 end loop;
 if not pending then
  perform hp_ella.apply_batch(batch,false);
  update hp_ella.settings set last_write=now();
 end if;
 insert into hp_ella.events(state,changes,request_id,payload_hash)
 values(case when pending then 'pending' else 'applied' end,batch,rid,checksum) returning * into e;
 return jsonb_build_object('status',e.state,'id',e.id);
end $$;
revoke all on function public.hp_ella_api(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.hp_ella_api(text,jsonb) to service_role;
revoke all on all functions in schema hp_ella from public,anon,authenticated,service_role;
