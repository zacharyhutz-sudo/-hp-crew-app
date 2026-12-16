-- Request terms are fixed at publication. Each shared task accepts one
-- response, recorded against the authenticated homeowner and server time.
alter table hp_home.entries add column request_spec jsonb, add column response_data jsonb,
  add column responder_name text, add column issued_by uuid;

create or replace function public.hp_home_request(op text,p jsonb,staff uuid,session_digest text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  spec jsonb;
  answers jsonb;
  fields jsonb;
  category text;
  decision text;
  summary_text text;
  respondent text;
  who uuid;
  j uuid := (p->>'job')::uuid;
  target uuid := (p->>'person')::uuid;
  item uuid := (p->>'item')::uuid;
  member uuid;
  path_key text;
  result jsonb;
  kind_key text := p->>'kind';
  is_staff boolean := staff is not null;
begin
 if is_staff then
   if not exists(select 1 from public.profiles where id=staff and role='approver' and is_active) then raise exception 'denied'; end if;
   if op='inbox' then
     return jsonb_build_object('items',coalesce((select jsonb_agg(jsonb_build_object(
       'id',e.id,'job',e.job,'project',b.title,'number',b.job_number,'name',coalesce(e.responder_name,a.name),
       'request',e.request_spec,'response',e.response_data,
       'title',e.title,'note',e.note,'reply',e.reply,'kind',e.kind,'state',e.state,
       'file',e.file_path is not null,'created',e.submitted_at,'reviewed',e.reviewed_at,'hidden',e.hidden
     ) order by e.submitted_at desc) from hp_home.entries e join public.jobs b on b.id=e.job
       left join hp_home.people a on a.id=e.author where e.submitted_at is not null),'[]'::jsonb),
       'newInvoices',(select coalesce(jsonb_agg(b.title),'[]'::jsonb) from hp_home.sharing sh join public.jobs b on b.id=sh.job where sh.has_new),
       'failures',(select coalesce(jsonb_agg(b.title),'[]'::jsonb) from hp_home.sharing sh join public.jobs b on b.id=sh.job
       where sh.ids is not null and (sh.failed or (sh.snapshot->>'modified')::timestamptz<now()-interval '6 hours' or sh.customer is distinct from b.qbo_customer_id::text)));
   end if;
 elsif op='redeem' then
   update hp_home.people set invite_hash=null,expires=null,last_seen=now()
     where invite_hash=p->>'invite' and expires>now() and exists(select from hp_home.members where person=people.id)
     returning id into who;
   if who is null then raise exception 'expired'; end if;
   delete from hp_home.sessions where expires<=now() or person=who;
   insert into hp_home.sessions values(session_digest,who,now()+interval '30 days');
   return '{}'::jsonb;
 elsif op='logout' then
   delete from hp_home.sessions where digest=session_digest;
   return '{}'::jsonb;
 else
   select a.id into who from hp_home.sessions s join hp_home.people a on a.id=s.person
     where s.digest=session_digest and s.expires>now() for update of a;
   if who is null then raise exception 'expired'; end if;
   if j is null and op='view' then
     select m.job into j from hp_home.members m join public.jobs b on b.id=m.job
     where m.person=who order by b.created_at desc limit 1;
   end if;
   if not exists(select from hp_home.members where person=who and job=j) then raise exception 'denied'; end if;
 end if;
 if not exists(select from public.jobs where id=j) then raise exception 'denied'; end if;
 member:=coalesce(staff,who);
 if op='view' then
   -- Explicit projection: no access codes, addresses, internal notes, rates,
   -- staff phones, credentials, file paths or other homeowners' identities.
   select jsonb_build_object('job',b.id,'title',b.title,
     'summary',(select to_jsonb(s)-'job' from hp_home.summary s where s.job=j),
     'entries',coalesce((select jsonb_agg(jsonb_build_object(
       'id',e.id,'kind',e.kind,'title',e.title,'note',e.note,'day',e.day,'file',e.file_path is not null,
       'request',e.request_spec,'response',e.response_data,'submitted',e.submitted_at,
       'respondent',case when is_staff then e.responder_name end,'homeowner',e.homeowner,'state',e.state,'reply',e.reply,'created',e.created) order by e.created desc)
       from hp_home.entries e where e.job=j and not e.hidden),'[]'::jsonb)
   ) into result from public.jobs b where b.id=j;
   select result||jsonb_build_object(
     'visits',case when sh.schedule then (select coalesce(jsonb_agg(distinct work_date order by work_date),'[]'::jsonb)
       from public.assignments where job_id=j and work_date >= (now() at time zone 'America/New_York')::date)
       else '[]'::jsonb end,
     'billing',case when sh.customer=b.qbo_customer_id::text and sh.ids is not null then sh.snapshot end,
     'stale',sh.ids is not null and (sh.failed or (sh.snapshot->>'modified')::timestamptz<now()-interval '6 hours'),
     'automatic',sh.ids is not null
   )||case when is_staff then jsonb_build_object('schedule',sh.schedule,'failed',sh.failed or sh.customer is distinct from b.qbo_customer_id::text and sh.ids is not null)
     else '{}'::jsonb end into result from public.jobs b left join hp_home.sharing sh on sh.job=b.id where b.id=j;
   if is_staff then
     return result||jsonb_build_object('people',coalesce((select jsonb_agg(jsonb_build_object(
       'id',a.id,'name',a.name,'phone',a.phone,'email',a.email,'expires',a.expires,'last_seen',a.last_seen,
       'jobs',coalesce((select jsonb_agg(jsonb_build_object('id',b.id,'title',b.title))
         from hp_home.members m join public.jobs b on b.id=m.job where m.person=a.id),'[]'::jsonb)
     ) order by a.name) from hp_home.people a),'[]'::jsonb));
   end if;
   return result||jsonb_build_object('jobs',(select jsonb_agg(jsonb_build_object('id',b.id,'title',b.title) order by b.created_at desc)
     from hp_home.members m join public.jobs b on b.id=m.job where m.person=who));
 end if;
 if op='download' then
   select file_path into path_key from hp_home.entries where id=item and job=j and (is_staff or not hidden);
   if path_key is null then raise exception 'denied'; end if;
   return jsonb_build_object('path',path_key);
 end if;
 if op='reserve' then
   if (select count(*) from hp_home.uploads where owner_id=member and created>now()-interval '1 hour')>=60 then raise exception 'limit'; end if;
   path_key:=j::text||'/'||gen_random_uuid()::text||'.'||(p->>'extension');
   insert into hp_home.uploads(path,job,owner_id) values(path_key,j,member);
   return jsonb_build_object('path',path_key);
 end if;
 if op in ('post','request') then
   if op='request' then
     if not is_staff or kind_key is distinct from 'task' then raise exception 'denied'; end if;
     category:=p->>'category';
     if category in ('form','selection') then
       fields:=(p->>'fields')::jsonb;
       if jsonb_typeof(fields) is distinct from 'array' or jsonb_array_length(fields) not between
         (case when category='form' then 1 else 2 end) and 8 then raise exception 'invalid'; end if;
       if exists(select from jsonb_array_elements(fields) f where jsonb_typeof(f)<>'string'
          or length(trim(f#>>'{}')) not between 1 and 120)
          or (select count(distinct lower(trim(x))) from jsonb_array_elements_text(fields) x)<>jsonb_array_length(fields)
          then raise exception 'invalid'; end if;
       spec:=jsonb_build_object('type',category,'fields',fields);
     elsif category='change' then
       if coalesce(p->>'amount','') !~ '^-?[0-9]{1,9}([.][0-9]{1,2})?$'
         or length(trim(coalesce(p->>'impact',''))) not between 1 and 160
         or length(trim(coalesce(p->>'note','')))=0 then raise exception 'invalid'; end if;
       spec:=jsonb_build_object('type',category,'amount',(p->>'amount')::numeric,'impact',trim(p->>'impact'));
     else raise exception 'invalid';
     end if;
     perform 1 from public.jobs where id=j for update;
     if exists(select from hp_home.entries where job=j and lower(title)=lower(trim(p->>'title'))
       and request_spec->>'type'=category and state='open' and not hidden) then raise exception 'duplicate_request'; end if;
   end if;
   if not is_staff and kind_key not in ('photo','spec','document','task') then raise exception 'denied'; end if;
   if kind_key='trade' and concat(p->>'title',p->>'note') ~ '[0-9]' then raise exception 'trade'; end if;
   if nullif(p->>'path','') is not null then
     delete from hp_home.uploads where path=p->>'path' and job=j and owner_id=member and created>now()-interval '2 hours'
       and exists(select 1 from storage.objects o where o.bucket_id='hp-home-private' and o.name=path)
       returning path into path_key;
     if path_key is null then raise exception 'file'; end if;
   end if;
   if not is_staff and kind_key<>'task' and path_key is null then raise exception 'file'; end if;
   if kind_key='invoice' then perform 1 from public.jobs where id=j for update; end if;
   if kind_key='invoice' and exists(select from hp_home.sharing where job=j and ids is not null) then raise exception 'manual'; end if;
   insert into hp_home.entries(job,kind,title,note,day,file_path,homeowner,author,submitted_at,request_spec,issued_by)
     values(j,kind_key,trim(p->>'title'),nullif(trim(p->>'note'),''),nullif(p->>'day','')::date,path_key,not is_staff,who,case when not is_staff then now() end,spec,staff);
   return '{}'::jsonb;
 end if;
 if op='answer' and not is_staff then
   select request_spec into spec from hp_home.entries where id=item and job=j and kind='task'
     and not homeowner and state='open' and not hidden for update;
   if spec is null then raise exception 'changed'; end if;
   category:=spec->>'type';
   answers:=(p->>'answers')::jsonb;
   if jsonb_typeof(answers) is distinct from 'array' then raise exception 'invalid'; end if;
   if exists(select from jsonb_array_elements(answers) a where jsonb_typeof(a)<>'string'
      or length(trim(a#>>'{}')) not between 1 and 500) then raise exception 'invalid'; end if;
   decision:=answers->>0;
   if category='form' then
     if jsonb_array_length(answers)<>jsonb_array_length(spec->'fields') then raise exception 'invalid'; end if;
     summary_text:='Form submitted';
   elsif category='selection' then
     if jsonb_array_length(answers)<>1 or not ((spec->'fields') ? decision) then raise exception 'invalid'; end if;
     summary_text:='Selected · '||decision;
   elsif category='change' then
     if jsonb_array_length(answers)<>1 or decision not in ('Approve','Decline') or
       (p->>'confirm') is distinct from decision then raise exception 'invalid'; end if;
     summary_text:=case when decision='Approve' then 'Approved' else 'Declined' end;
   else raise exception 'invalid';
   end if;
   select name into respondent from hp_home.people where id=who;
   update hp_home.entries set state='submitted',submitted_at=now(),author=who,responder_name=respondent,
     reply=summary_text,response_data=jsonb_build_object('values',answers,'comment',nullif(trim(p->>'comment'),''))
     where id=item and job=j;
   return '{}'::jsonb;
 end if;
 if op='reply' and not is_staff then
   update hp_home.entries set state='submitted',submitted_at=now(),author=who,reply=trim(p->>'reply')
     where id=item and job=j and kind='task' and not homeowner and state='open' and not hidden and request_spec is null and length(trim(p->>'reply'))>0;
   if not found then raise exception 'changed'; end if;
   return '{}'::jsonb;
 end if;
 if not is_staff then raise exception 'denied'; end if;
 if op='review' then
   update hp_home.entries set reviewed_at=case when p->>'done'='yes' then now() end,
     reviewed_by=case when p->>'done'='yes' then staff end where id=item and job=j and submitted_at is not null;
   if not found then raise exception 'denied'; end if;
 elsif op='schedule' then
   insert into hp_home.sharing(job,schedule) values(j,p->>'enabled'='yes') on conflict(job) do update set schedule=excluded.schedule;
 elsif op='summary' then
   perform 1 from public.jobs where id=j for update;
   if exists(select from hp_home.sharing where job=j and ids is not null) then p:=p-'remaining'-'due'; end if;
   insert into hp_home.summary(job,headline,upcoming,remaining,due)
     values(j,trim(p->>'headline'),trim(p->>'upcoming'),nullif(p->>'remaining','')::numeric,nullif(p->>'due','')::numeric)
     on conflict(job) do update set headline=excluded.headline,upcoming=excluded.upcoming,
       remaining=excluded.remaining,due=excluded.due,modified=now();
 elsif op='hide' then
   update hp_home.entries set hidden=true where id=item and job=j;
 elsif op='complete' then
   update hp_home.entries set state='done' where id=item and job=j and kind in ('task','timeline') and (request_spec is null or state='submitted');
   if not found then raise exception 'changed'; end if;
 elsif op='add' then
   insert into hp_home.people(name,email,phone) values(trim(p->>'name'),nullif(trim(p->>'email'),''),nullif(trim(p->>'phone'),'')) returning id into target;
   insert into hp_home.members values(target,j);
 else
   perform 1 from hp_home.people where id=target for update;
   if not found then raise exception 'denied'; end if;
   if op='attach' then
     insert into hp_home.members values(target,j);
   elsif not exists(select from hp_home.members where person=target and job=j) then raise exception 'denied';
   elsif op='invite' then
     update hp_home.people set invite_hash=p->>'invite',expires=now()+interval '7 days' where id=target;
     return '{}'::jsonb;
   elsif op='edit' then
     update hp_home.people set name=trim(p->>'name'),email=nullif(trim(p->>'email'),''),phone=nullif(trim(p->>'phone'),'') where id=target;
   elsif op='remove' then
     delete from hp_home.members where person=target and job=j;
     if not exists(select from hp_home.members where person=target) then delete from hp_home.people where id=target; end if;
   elsif op='delete' then
     delete from hp_home.people where id=target;
   elsif op<>'revoke' then raise exception 'denied';
   end if;
   -- Membership/contact changes invalidate old links and sessions immediately.
   delete from hp_home.sessions where person=target;
   update hp_home.people set invite_hash=null,expires=null,last_seen=null where id=target;
 end if;
 return '{}'::jsonb;
end $$;
revoke all on function public.hp_home_request(text,jsonb,uuid,text) from public,anon,authenticated;
grant execute on function public.hp_home_request(text,jsonb,uuid,text) to service_role;
