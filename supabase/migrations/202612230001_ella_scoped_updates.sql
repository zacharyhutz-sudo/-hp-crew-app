-- Target the single integration settings row explicitly for safe-update enforcement.
create or replace function public.hp_ella_admin(action text, args jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' set timezone='UTC' set lock_timeout='3s' as $$
declare s hp_ella.settings; e hp_ella.events; actor_id uuid:=auth.uid(); result jsonb;
begin
 if actor_id is null or public.is_approver() is not true then raise exception 'Approver required.'; end if;
 select * into strict s from hp_ella.settings for update;
 if action in ('issue','revoke','mode') then
  if (args->>'revision')::int is distinct from s.revision then raise exception 'Settings changed. Refresh first.'; end if;
  if action='issue' then
   if coalesce(args->>'hash','') !~ '^[0-9a-f]{64}$' then raise exception 'Invalid key.'; end if;
   update hp_ella.settings set key_hash=args->>'hash',issued=now(),last_seen=null,mode='off',revision=revision+1 where singleton = true;
  elsif action='revoke' then
   update hp_ella.settings set key_hash=null,issued=null,last_seen=null,mode='off',revision=revision+1 where singleton = true;
  else
   if s.key_hash is null then raise exception 'Generate a key first.'; end if;
   update hp_ella.settings set mode=args->>'mode',revision=revision+1 where singleton = true;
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
create or replace function public.hp_ella_api(digest_hex text, body jsonb) returns jsonb
language plpgsql security definer set search_path='' set timezone='UTC' set lock_timeout='3s' as $$
declare
 s hp_ella.settings; e hp_ella.events; today date:=(now() at time zone 'America/New_York')::date;
 d1 date; d2 date; result jsonb; c jsonb; prev jsonb; target jsonb; batch jsonb:='[]';
 a public.assignments; pending boolean; rid text; checksum text; op text;
begin
 select * into strict s from hp_ella.settings for update;
 if s.mode='off' or digest_hex is null or digest_hex is distinct from s.key_hash then raise exception 'Access denied.'; end if;
 update hp_ella.settings set last_seen=now() where singleton = true;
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
  update hp_ella.settings set last_write=now() where singleton = true;
 end if;
 insert into hp_ella.events(state,changes,request_id,payload_hash)
 values(case when pending then 'pending' else 'applied' end,batch,rid,checksum) returning * into e;
 return jsonb_build_object('status',e.state,'id',e.id);
end $$;
revoke all on function public.hp_ella_api(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.hp_ella_api(text,jsonb) to service_role;
revoke all on all functions in schema hp_ella from public,anon,authenticated,service_role;
