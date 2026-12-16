-- Homeowners never receive Supabase credentials. The server submits only
-- hashes of random invitation/session secrets and validates staff separately.
create schema hp_home;
revoke all on schema hp_home from public,anon,authenticated;
create table hp_home.people(
 id uuid primary key default gen_random_uuid(), name text not null check(length(trim(name)) between 1 and 100),
 email text, phone text, invite_hash text unique, expires timestamptz, last_seen timestamptz
);
create unique index unique_home_email on hp_home.people(lower(email)) where email is not null;
create unique index unique_home_phone on hp_home.people(regexp_replace(phone,'[^0-9]','','g')) where phone is not null;
create table hp_home.members(
 person uuid references hp_home.people on delete cascade, job uuid references public.jobs on delete cascade,
 primary key(person,job)
);
create table hp_home.sessions(
 digest text primary key,person uuid not null references hp_home.people on delete cascade, expires timestamptz not null
);
create table hp_home.summary(
 job uuid primary key references public.jobs on delete cascade, headline text, upcoming text,
 remaining numeric(14,2), due numeric(14,2), modified timestamptz default now()
);
create table hp_home.entries(
 id uuid primary key default gen_random_uuid(), job uuid not null references public.jobs on delete cascade,
 kind text not null check(kind in ('timeline','visit','trade','invoice','estimate','plan','permit','document','photo','spec','task')),
 title text not null check(length(trim(title)) between 1 and 160), note text, day date, file_path text unique,
 homeowner boolean not null default false, author uuid references hp_home.people on delete set null,
 state text not null default 'open' check(state in ('open','submitted','done')), reply text,
 created timestamptz not null default now(), hidden boolean not null default false
);
create index home_entries_job on hp_home.entries(job,created);
create table hp_home.uploads(
 path text primary key, job uuid not null references public.jobs on delete cascade,
 owner_id uuid not null, created timestamptz not null default now()
);
alter table hp_home.people enable row level security;
alter table hp_home.members enable row level security;
alter table hp_home.sessions enable row level security;
alter table hp_home.summary enable row level security;
alter table hp_home.entries enable row level security;
alter table hp_home.uploads enable row level security;
revoke all on all tables in schema hp_home from public,anon,authenticated;

create function public.hp_home_request(op text,p jsonb,staff uuid,session_digest text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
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
       'homeowner',e.homeowner,'state',e.state,'reply',e.reply,'created',e.created) order by e.created desc)
       from hp_home.entries e where e.job=j and not e.hidden),'[]'::jsonb)
   ) into result from public.jobs b where b.id=j;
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
   select file_path into path_key from hp_home.entries where id=item and job=j and not hidden;
   if path_key is null then raise exception 'denied'; end if;
   return jsonb_build_object('path',path_key);
 end if;
 if op='reserve' then
   if (select count(*) from hp_home.uploads where owner_id=member and created>now()-interval '1 hour')>=60 then raise exception 'limit'; end if;
   path_key:=j::text||'/'||gen_random_uuid()::text||'.'||(p->>'extension');
   insert into hp_home.uploads(path,job,owner_id) values(path_key,j,member);
   return jsonb_build_object('path',path_key);
 end if;
 if op='post' then
   if not is_staff and kind_key not in ('photo','spec','document','task') then raise exception 'denied'; end if;
   if kind_key='trade' and concat(p->>'title',p->>'note') ~ '[0-9]' then raise exception 'trade'; end if;
   if nullif(p->>'path','') is not null then
     delete from hp_home.uploads where path=p->>'path' and job=j and owner_id=member and created>now()-interval '2 hours'
       and exists(select 1 from storage.objects o where o.bucket_id='hp-home-private' and o.name=path)
       returning path into path_key;
     if path_key is null then raise exception 'file'; end if;
   end if;
   if not is_staff and kind_key<>'task' and path_key is null then raise exception 'file'; end if;
   insert into hp_home.entries(job,kind,title,note,day,file_path,homeowner,author)
     values(j,kind_key,trim(p->>'title'),nullif(trim(p->>'note'),''),nullif(p->>'day','')::date,path_key,not is_staff,who);
   return '{}'::jsonb;
 end if;
 if op='reply' and not is_staff then
   update hp_home.entries set state='submitted',reply=trim(p->>'reply')
     where id=item and job=j and kind='task' and not homeowner and state='open' and not hidden and length(trim(p->>'reply'))>0;
   if not found then raise exception 'changed'; end if;
   return '{}'::jsonb;
 end if;
 if not is_staff then raise exception 'denied'; end if;
 if op='summary' then
   insert into hp_home.summary(job,headline,upcoming,remaining,due)
     values(j,trim(p->>'headline'),trim(p->>'upcoming'),nullif(p->>'remaining','')::numeric,nullif(p->>'due','')::numeric)
     on conflict(job) do update set headline=excluded.headline,upcoming=excluded.upcoming,
       remaining=excluded.remaining,due=excluded.due,modified=now();
 elsif op='hide' then
   update hp_home.entries set hidden=true where id=item and job=j;
 elsif op='complete' then
   update hp_home.entries set state='done' where id=item and job=j and kind in ('task','timeline');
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
