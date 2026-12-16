-- Expose only the names and job references needed for historical lookup.
create or replace function public.crew_trade_history()
returns table(contact text,company text,trade text,job_number text,title text)
language sql stable security definer set search_path='' as $$
  select coalesce(p.full_name,s.contact_name,t.source_name)::text,
    coalesce(s.company_name,t.legacy_company)::text,coalesce(s.trade,t.legacy_trade)::text,
    j.job_number::text,j.title::text
  from hp_legacy.trade_contacts t
  join hp_legacy.project_contacts c using(source_name)
  join hp_legacy.project_map m using(source_id)
  join public.jobs j on j.id=m.job_id
  left join public.profiles p on p.id=t.profile_id
  left join public.subcontractors s on s.id=t.subcontractor_id
  where public.is_admin_or_office()
  order by 1,4;
$$;
revoke all on function public.crew_trade_history() from public,anon;
grant execute on function public.crew_trade_history() to authenticated;
