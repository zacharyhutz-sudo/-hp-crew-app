-- Only job-linked sources can be shared. The customer API never accepts a bucket or file path.
alter table hp_home.sharing add column phases boolean not null default false,
 add column team boolean not null default false;
alter table hp_home.entries add column source_key text, add column milestone uuid references public.job_phases(id) on delete set null;
create unique index home_source_once on hp_home.entries(job,source_key) where not hidden;
alter table hp_home.members add column alerts boolean not null default false;
create table hp_home.templates(
 id uuid primary key default gen_random_uuid(), title text not null, spec jsonb not null,
 created timestamptz default now(), unique(title,spec)
);
create table hp_home.watchers(
 job uuid references public.jobs on delete cascade, actor uuid references public.profiles on delete cascade,
 primary key(job,actor)
);
create table hp_home.mail(
 id uuid primary key default gen_random_uuid(), job uuid not null references public.jobs on delete cascade,
 person uuid references hp_home.people on delete cascade, actor uuid references public.profiles on delete cascade,
 created timestamptz not null default now(), available timestamptz not null default now(), tries int not null default 0,
 check ((person is null)<>(actor is null))
);
create index mail_ready on hp_home.mail(available);
alter table hp_home.templates enable row level security;
alter table hp_home.watchers enable row level security;
alter table hp_home.mail enable row level security;
revoke all on hp_home.templates,hp_home.watchers,hp_home.mail from public,anon,authenticated;

create view hp_home.catalogue as
select distinct on (f.job,f.path) f.job,md5(f.path) as key,f.path,f.title,f.day,f.kind
from (
 select d.job_id as job,v.path,'Progress photo '||v.n as title,d.report_date as day,'photo' as kind
 from public.daily_reports d cross join lateral unnest(d.photo_paths) with ordinality v(path,n)
 where v.path like 'daily-reports/'||d.author_id::text||'/%'
 union all select job_id,approval_doc_path,'Selection · '||product_name,approved_date,'document'
 from public.customer_selections where approval_doc_path like 'selections/%'
 union all select job_id,approval_doc_path,'Change order · '||title,created_at::date,'document'
 from public.change_orders where approval_doc_path like 'change-orders/%'
 union all select job_id,warranty_path,'Warranty · '||left(description,80),created_at::date,'document'
 from public.punch_items where warranty_path like 'warranties/%'
) f join storage.objects o on o.name=f.path and o.bucket_id='hp-ops-files'
where f.path ~* '[.](pdf|jpg|jpeg|png|webp|heic|heif)$' and f.path not like '%..%'
order by f.job,f.path,f.day desc;
revoke all on hp_home.catalogue from public,anon,authenticated;

-- A short generic alert, never a login link, file, balance or reply.
create function hp_home.notify_job(j uuid, to_office boolean) returns void language plpgsql set search_path='' as $$
begin
 if to_office then
   insert into hp_home.mail(job,actor) select job,actor from hp_home.watchers where job=j;
 else
   insert into hp_home.mail(job,person) select job,person from hp_home.members where job=j and alerts;
 end if;
end $$;
create function hp_home.alert_change() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_table_name='entries' then
   if tg_op='INSERT' then perform hp_home.notify_job(new.job,new.homeowner);
   elsif new.submitted_at is distinct from old.submitted_at then perform hp_home.notify_job(new.job,true);
   end if;
 elsif tg_table_name='sharing' then
   if new.snapshot is not null and (new.snapshot-'modified') is distinct from (old.snapshot-'modified')
     then perform hp_home.notify_job(new.job,false); end if;
 end if;
 return new;
end $$;
create trigger home_activity after insert or update of submitted_at on hp_home.entries
 for each row execute function hp_home.alert_change();
create trigger home_invoice after update of snapshot on hp_home.sharing
 for each row execute function hp_home.alert_change();
create function public.hp_home_mail(ack uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 if ack is not null then delete from hp_home.mail where id=ack;return '{}'::jsonb;end if;
 delete from hp_home.mail where created<now()-interval '23 hours';
 with batch as (
   select q.id,coalesce(u.email,p.email) as recipient,q.actor is not null as office
   from hp_home.mail q
   left join hp_home.members m on m.job=q.job and m.person=q.person and m.alerts
   left join hp_home.people p on p.id=m.person
   left join hp_home.watchers w on w.job=q.job and w.actor=q.actor
   left join public.profiles a on a.id=w.actor and a.role='approver' and a.is_active
   left join auth.users u on u.id=a.id and u.email_confirmed_at is not null
   where q.available<=now() and q.tries<5 and coalesce(u.email,p.email) is not null
   order by q.created limit 5 for update of q skip locked
 ), claimed as (
   update hp_home.mail q set tries=tries+1,available=now()+interval '10 minutes'
   from batch b where q.id=b.id returning b.*
 ) select coalesce(jsonb_agg(to_jsonb(c)),'[]'::jsonb) into result from claimed c;
 return result;
end $$;
revoke all on function public.hp_home_mail(uuid) from public,anon,authenticated;
grant execute on function public.hp_home_mail(uuid) to service_role;

-- Keep existing membership and session checks in one place.
alter function public.hp_home_request(text,jsonb,uuid,text) set schema hp_home;
revoke all on function hp_home.hp_home_request(text,jsonb,uuid,text) from public,anon,authenticated,service_role;
create function public.hp_home_request(op text,p jsonb,staff uuid,session_digest text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v jsonb; j uuid; who uuid; s hp_home.sharing%rowtype; source hp_home.catalogue%rowtype;
 enabled boolean:=coalesce(p->>'enabled'='yes',false);
 admin boolean:=staff is not null;
begin
 if op in ('redeem','logout','inbox','reserve','request','answer','reply','complete','hide','review','schedule','add','attach','remove','delete','invite','revoke','post') then
   return hp_home.hp_home_request(op,p,staff,session_digest);
 end if;
 if op='edit' then
   v:=hp_home.hp_home_request(op,p,staff,session_digest);
   update hp_home.members set alerts=false where person=(p->>'person')::uuid;
   delete from hp_home.mail where person=(p->>'person')::uuid;
   return v;
 end if;
 if op='summary' then
   v:=hp_home.hp_home_request(op,p,staff,session_digest);
   perform hp_home.notify_job((p->>'job')::uuid,false);
   return v;
 end if;
 if op='download' then
   v:=hp_home.hp_home_request(op,p,staff,session_digest);
   if exists(select from hp_home.entries where id=(p->>'item')::uuid and source_key like 'file:%') then
     if not exists(select from hp_home.catalogue where job=(p->>'job')::uuid and path=v->>'path') then raise exception 'denied'; end if;
     return v||jsonb_build_object('ops',true);
   end if;
   return v;
 end if;
 v:=hp_home.hp_home_request('view',p,staff,session_digest);
 j:=(v->>'job')::uuid;
 if not admin then select person into who from hp_home.sessions where digest=session_digest and expires>now(); end if;
 if op='alerts' then
   if admin then
     if enabled then insert into hp_home.watchers values(j,staff) on conflict do nothing;
     else delete from hp_home.watchers where job=j and actor=staff;
       delete from hp_home.mail where job=j and actor=staff; end if;
   else
     update hp_home.members set alerts=enabled where job=j and person=who and
       (not enabled or exists(select from hp_home.people where id=who and email is not null));
     if not found then raise exception 'email';end if;
     if not enabled then delete from hp_home.mail where job=j and person=who;end if;
   end if;
   return '{}'::jsonb;
 end if;
 if op='view' then
   select * into s from hp_home.sharing where job=j;
   v:=v||jsonb_build_object(
    'alerts',case when admin then exists(select from hp_home.watchers where actor=staff and job=j)
       else exists(select from hp_home.members where person=who and job=j and alerts) end,
    'hasEmail',case when admin then exists(select from auth.users where id=staff and email_confirmed_at is not null and email is not null)
       else exists(select from hp_home.people where id=who and email is not null) end);
   if s.phases or admin then
     v:=v||jsonb_build_object('phasesOn',coalesce(s.phases,false),
       'target',(select target_end_date from public.jobs where id=j),
       'phases',coalesce((select jsonb_agg(jsonb_build_object('id',ph.id,'title',phase_name,'start',start_date,'end',end_date,'state',status,
          'photos',coalesce((select jsonb_agg(e.id order by e.created) from hp_home.entries e
            where e.job=j and e.milestone=ph.id and not e.hidden and e.kind='photo'),'[]'::jsonb))
        order by start_date nulls last,created_at,id) from public.job_phases ph where job_id=j),'[]'::jsonb));
   end if;
   if s.team or admin then
     v:=v||jsonb_build_object('teamOn',coalesce(s.team,false),
      'trades',coalesce((select jsonb_agg(jsonb_build_object('company',company_name,'trade',trade) order by company_name)
       from (select distinct trim(b.company_name) company_name,trim(b.trade) trade
       from public.work_orders w join public.subcontractors b on b.id=w.subcontractor_id
       where w.job_id=j and b.is_active and w.status in ('accepted','in_progress','completed','invoiced','paid')
       and concat(b.company_name,b.trade) !~* '(@|https?:|www[.])'
       and length(regexp_replace(concat(b.company_name,b.trade),'[^0-9]','','g'))<7) t),'[]'::jsonb));
   end if;
   if admin then
     v:=v||jsonb_build_object(
       'catalogue',coalesce((select jsonb_agg(jsonb_build_object('key',c.key,'title',c.title,'kind',c.kind,'day',c.day)
        order by c.day desc nulls last,c.title) from hp_home.catalogue c where c.job=j and not exists(
        select from hp_home.entries e where e.job=j and e.source_key='file:'||c.key and not e.hidden)),'[]'::jsonb),
       'templates',coalesce((select jsonb_agg(jsonb_build_object('id',id,'title',title,'spec',spec) order by title) from hp_home.templates),'[]'::jsonb),
       'estimates',coalesce((select jsonb_agg(source_key) from hp_home.entries where job=j and not hidden and source_key like 'estimate:%'),'[]'::jsonb));
   end if;
   return v;
 end if;
 if not admin then raise exception 'denied';end if;
 if op='projectSetting' then
   insert into hp_home.sharing(job) values(j) on conflict do nothing;
   if p->>'field'='phases' then update hp_home.sharing set phases=enabled where job=j;
   elsif p->>'field'='team' then update hp_home.sharing set team=enabled where job=j;
   else raise exception 'invalid';end if;
 elsif op in ('previewSource','shareSource') then
   select * into source from hp_home.catalogue where job=j and key=p->>'key';
   if not found then raise exception 'file';end if;
   if op='previewSource' then return jsonb_build_object('path',source.path,'ops',true);end if;
   if p->>'phase' is not null and (source.kind<>'photo' or not exists(
     select from public.job_phases where job_id=j and id=(p->>'phase')::uuid)) then raise exception 'denied';end if;
   insert into hp_home.entries(job,kind,title,day,file_path,source_key,issued_by,milestone)
     values(j,source.kind,left(source.title,160),source.day,source.path,'file:'||source.key,staff,(p->>'phase')::uuid)
     on conflict(file_path) do update set hidden=false,issued_by=staff,milestone=excluded.milestone
       where hp_home.entries.job=j and hp_home.entries.hidden and hp_home.entries.source_key=excluded.source_key;
   if not found then raise exception 'changed';end if;
 elsif op='saveTemplate' then
   insert into hp_home.templates(title,spec) select title,request_spec from hp_home.entries
     where job=j and id=(p->>'item')::uuid and request_spec->>'type' in ('selection','form') and not hidden
     on conflict do nothing;
   if not found then raise exception 'changed';end if;
 elsif op='removeTemplate' then
   delete from hp_home.templates where id=(p->>'item')::uuid;
 elsif op='shareEstimate' then
   if not exists(select from public.jobs where id=j and qbo_customer_id=p->>'customer') then raise exception 'denied';end if;
   insert into hp_home.entries(job,kind,title,note,day,source_key,issued_by)
    values(j,'estimate',p->>'title',p->>'note',(p->>'day')::date,'estimate:'||(p->>'key'),staff);
 else raise exception 'denied';end if;
 return '{}'::jsonb;
end $$;
revoke all on function public.hp_home_request(text,jsonb,uuid,text) from public,anon,authenticated;
grant execute on function public.hp_home_request(text,jsonb,uuid,text) to service_role;
