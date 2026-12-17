import React, { useEffect, useState, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useLang } from '../../i18n/LanguageContext';
import { AppTab, Icon } from '../../components/Sidebar';
import { todayNY, shiftDate, formatShortDate, getPayWeekRange, formatTimeNY, formatElapsed, computeNetHours } from '../../lib/dates';
import { Assignment, TimeEntry, CorrectionRequest, Job, WorkOrder, Expense, LaborRate } from '../../types/database';

const Inbox=React.lazy(()=>import('../../home/Inbox'));

interface OverviewPageProps {
  onNavigate?: (tab: AppTab, issues?: boolean) => void;
}

type KpiPanel = 'jobs' | 'clocked' | 'missing' | 'corrections' | null;

export const OverviewPage: React.FC<OverviewPageProps> = ({ onNavigate }) => {
  const { profile, session } = useAuth();
  const { lang, t } = useLang();
  const isApprover = profile?.role === 'approver';

  const [selectedKpi, setSelectedKpi] = useState<KpiPanel>(null);
  const [failed,setFailed]=useState(false);
  const [loading, setLoading] = useState(true);

  // Core KPI datasets
  const [todaysAssignments, setTodaysAssignments] = useState<Assignment[]>([]);
  const [openEntries, setOpenEntries] = useState<TimeEntry[]>([]);
  const [corrections, setCorrections] = useState<CorrectionRequest[]>([]);

  // Alert counts
  const [blockingDecisions, setBlockingDecisions] = useState(0);
  const [coiAlerts, setCoiAlerts] = useState(0);
  const [tagAlerts, setTagAlerts] = useState(0);
  const [overdueRentals, setOverdueRentals] = useState(0);
  const [pendingExpenses, setPendingExpenses] = useState(0);

  // Chart datasets
  const [weekEntries, setWeekEntries] = useState<TimeEntry[]>([]);
  const [allEntries, setAllEntries] = useState<TimeEntry[]>([]);
  const [activeJobs, setActiveJobs] = useState<Job[]>([]);
  const [workOrders, setWorkOrders] = useState<WorkOrder[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [rates, setRates] = useState<Record<string, number>>({});

  const today = todayNY();
  const soon30 = shiftDate(today, 30);
  const weekRange = getPayWeekRange(today);

  const load = useCallback(async () => {
    setLoading(true);
    const [
      asgnRes,
      openRes,
      corrRes,
      weekRes,
      jobsRes,
      decRes,
      certRes,
      vehRes,
      toolRes,
      allTimeRes,
      woRes,
      expRes,
      rateRes
    ] = await Promise.all([
      supabase.from('assignments').select('*, jobs(*), profiles(id, full_name, phone_e164)').eq('work_date', today).order('start_time'),
      supabase.from('time_entries').select('*, profiles!employee_id(id, full_name), jobs(id, job_number, title), time_breaks(*)').eq('status', 'open'),
      supabase.from('correction_requests').select('*, profiles!employee_id(id, full_name)').eq('status', 'open'),
      supabase.from('time_entries').select('id, status, work_date, clock_in_at, clock_out_at, time_breaks(*)').gte('work_date', weekRange.start).lte('work_date', weekRange.end),
      supabase.from('jobs').select('*').eq('status', 'active').order('job_number'),
      supabase.from('open_decisions').select('id', { count: 'exact', head: true }).eq('status', 'open').eq('blocks_tomorrow', true).eq('status','open'),
      supabase.from('subcontractor_certificates').select('id, expires_at').eq('is_current',true).lte('expires_at', soon30),
      supabase.from('vehicles').select('id, tag_expires_at').eq('is_active', true).lte('tag_expires_at', soon30),
      supabase.from('equipment_checkouts').select('id').eq('status', 'checked_out').lt('return_due_at', today),
      supabase.from('time_entries').select('id, employee_id, job_id, clock_in_at, clock_out_at, status, time_breaks(*)'),
      supabase.from('work_orders').select('id, job_id, agreed_amount'),
      isApprover ? supabase.from('expenses').select('id, job_id, amount_cents, status') : Promise.resolve({ data: [] }),
      isApprover ? supabase.from('labor_rates').select('*') : Promise.resolve({ data: [] })
    ]);

    setFailed([asgnRes,openRes,corrRes,weekRes,jobsRes,decRes,certRes,vehRes,toolRes,allTimeRes,woRes,expRes,rateRes].some(r=>'error' in r && !!r.error));
    setTodaysAssignments((asgnRes.data as Assignment[]) || []);
    setOpenEntries((openRes.data as TimeEntry[]) || []);
    setCorrections((corrRes.data as CorrectionRequest[]) || []);
    setWeekEntries((weekRes.data as TimeEntry[]) || []);
    setActiveJobs((jobsRes.data as Job[]) || []);
    setBlockingDecisions(decRes.count || 0);
    setCoiAlerts((certRes.data || []).length);
    setTagAlerts((vehRes.data || []).length);
    setOverdueRentals((toolRes.data || []).length);
    setAllEntries((allTimeRes.data as TimeEntry[]) || []);
    setWorkOrders((woRes.data as WorkOrder[]) || []);

    const expList = ((expRes as any).data as Expense[]) || [];
    setExpenses(expList);
    setPendingExpenses(expList.filter((e) => e.status === 'pending').length);

    const rateMap: Record<string, number> = {};
    for (const r of ((rateRes as any).data as LaborRate[]) || []) {
      rateMap[r.employee_id] = Number(r.hourly_cost || 0);
    }
    setRates(rateMap);
    setLoading(false);
  }, [today, soon30, weekRange.start, weekRange.end, isApprover]);

  useEffect(() => { load(); }, [load]);

  if (loading) return <div className="card">{t('loading')}</div>;

  if(failed) return <div className="card" role="alert">{lang==='es'?'No se pudo cargar el resumen.':'Unable to load the overview.'} <button className="btn btn-secondary" onClick={load}>{lang==='es'?'Reintentar':'Retry'}</button></div>;
  const clockedInToday = openEntries.filter((e) => e.work_date === today);
  const missingClockOuts = openEntries.filter((e) => e.work_date < today);

  const toggleKpi = (panel: KpiPanel) => {
    setSelectedKpi((prev) => (prev === panel ? null : panel));
  };

  // --- Chart 1: Current Pay Week Hours by Day (Sat -> Fri) ---
  const dayLabels = lang==='es'?['Sáb','Dom','Lun','Mar','Mié','Jue','Vie']:['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
  const dayIdxMap: Record<number, number> = { 6: 0, 0: 1, 1: 2, 2: 3, 3: 4, 4: 5, 5: 6 };
  const dailyHours = [0, 0, 0, 0, 0, 0, 0];
  for (const e of weekEntries) {
    const dow = new Date(`${e.work_date}T12:00:00Z`).getUTCDay();
    dailyHours[dayIdxMap[dow]] += computeNetHours(e);
  }
  const weeklyTotalHrs = dailyHours.reduce((a, b) => a + b, 0);
  const maxDailyHrs = Math.max(8, ...dailyHours);

  // --- Chart 2: Planned vs Actual Crew Days (Top 6 Active Jobs) ---
  const actualDaysByJob = new Map<string, number>();
  for (const e of allEntries) {
    if (!e.job_id) continue;
    actualDaysByJob.set(e.job_id, (actualDaysByJob.get(e.job_id) || 0) + computeNetHours(e) / 8);
  }
  const progressJobs = activeJobs
    .map((j) => ({
      label: `#${j.job_number} ${j.title}`,
      planned: Number(j.planned_crew_days || 0),
      actual: Math.round((actualDaysByJob.get(j.id) || 0) * 10) / 10
    }))
    .filter((x) => x.planned > 0 || x.actual > 0)
    .slice(0, 6);

  // --- Chart 3: Job Margin vs 30% Target (Approvers Only) ---
  const marginJobs = isApprover
    ? activeJobs
        .filter((j) => Number(j.contract_amount || 0) > 0)
        .map((j) => {
          const contract = Number(j.contract_amount || 0);
          const labor = allEntries
            .filter((e) => e.job_id === j.id)
            .reduce((s, e) => s + computeNetHours(e) * (rates[e.employee_id] || 0), 0);
          const subs = workOrders
            .filter((w) => w.job_id === j.id)
            .reduce((s, w) => s + Number(w.agreed_amount || 0), 0);
          const exps = expenses
            .filter((x) => x.job_id === j.id && x.status !== 'rejected')
            .reduce((s, x) => s + x.amount_cents / 100, 0);
          const pct = Math.round(((contract - (labor + subs + exps)) / contract) * 1000) / 10;
          return {
            label: `#${j.job_number} ${j.title}`,
            pct, incomplete: (!labor && !subs && !exps) || allEntries.some(e=>e.job_id===j.id && (!e.clock_out_at || !rates[e.employee_id]))
          };
        })
        .slice(0, 6)
    : [];

  const L=(en:string,es:string)=>lang==='es'?es:en;
  const pending=weekEntries.filter(e=>e.status==='pending' && e.clock_out_at && !corrections.some(c=>c.time_entry_id===e.id));
  const jobsToday=new Set(todaysAssignments.map(a=>a.job_id)).size;
  const alerts:[number,string,AppTab,boolean?][]=[
    [missingClockOuts.length,t('missingClockOuts'),'review',true],
    [corrections.length,t('openCorrections'),'review',true],
    [blockingDecisions,L('Decisions blocking tomorrow','Decisiones para mañana'),'execution'],
    [pendingExpenses,L('Receipts to review','Recibos por revisar'),'expenses'],
    [overdueRentals,L('Overdue equipment','Equipo atrasado'),'fleet',true],
    [coiAlerts,L('Certificates due or expired','Certificados por renovar'),'subs'],
    [tagAlerts,L('Vehicle tags due','Matrículas por renovar'),'fleet']
  ];
  const cards:[Exclude<KpiPanel,null>,string,number][]=[
    ['jobs',t('todaysJobs'),jobsToday],['clocked',t('clockedInNow'),clockedInToday.length],
    ['missing',t('missingClockOuts'),missingClockOuts.length],['corrections',t('openCorrections'),corrections.length]
  ];
  const selected=selectedKpi==='missing'?missingClockOuts:clockedInToday;
  return <div className="dashboard">
    <div className="page-heading"><div><small>{t('overviewTitle')}</small>
      <h2>{new Intl.DateTimeFormat(lang==='es'?'es-US':'en-US',{weekday:'long',month:'long',day:'numeric',timeZone:'UTC'}).format(new Date(today+'T12:00Z'))}</h2></div>
      <button className="btn btn-secondary reload" aria-label={L('Refresh','Actualizar')} onClick={load}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2 7M20 4v7h-7"/></svg><span>{L('Refresh','Actualizar')}</span></button>
    </div>
    {isApprover&&session?.access_token&&<React.Suspense fallback={null}><Inbox token={session.access_token} es={lang==='es'}/></React.Suspense>}
    {alerts.some(([n])=>n>0)&&<section className="attention card">
      <h3>{L('Needs attention','Requiere atención')}</h3>
      {alerts.filter(([n])=>n>0).map(([n,label,tab,issues])=>
        <button key={label} onClick={()=>tab==='review'&&!isApprover?toggleKpi(label===t('missingClockOuts')?'missing':'corrections'):onNavigate?.(tab,issues)}>
          <b>{n}</b><span>{label}</span>›
        </button>)}
    </section>}
    <div className="stats">{cards.map(([key,label,n])=>
      <button className="kpi-card" key={key} aria-expanded={key===selectedKpi} onClick={()=>toggleKpi(key)}>
        <span className="stat-label"><i className={'stat-glyph '+key}><Icon name={key==='clocked'?'hours':key}/></i>{label}</span><b className={n&&key==='missing'?'late':''}>{n}</b>
      </button>)}</div>
    {selectedKpi && <section className="card">
      <h3>{cards.find(c=>c[0]===selectedKpi)?.[1]}</h3>
      {selectedKpi==='jobs'?todaysAssignments.map(a=><p key={a.id}><strong>{a.profiles?.full_name}</strong> · {a.jobs?.title}<br/>
        <small>{a.start_time} – {a.end_time} · {a.acknowledged_at?t('acknowledged'):t('notAcknowledged')}</small></p>):
        selectedKpi==='corrections'?corrections.map(c=><p key={c.id}><strong>{c.profiles?.full_name}</strong> · {c.reason}</p>):
        selected.map(e=><p key={e.id}><strong>{e.profiles?.full_name}</strong> · {e.jobs?.title||t('unassignedJob')}<br/>
          {formatShortDate(e.work_date,lang)} · {formatTimeNY(e.clock_in_at,lang)}
          {selectedKpi==='clocked'&&<> · {formatElapsed(e.clock_in_at,e.time_breaks)} {e.time_breaks?.some(b=>!b.break_end_at)&&t('onBreak')}</>}</p>)}
      {!cards.find(c=>c[0]===selectedKpi)?.[2]&&<p className="muted">{L('Nothing here today.','Sin registros.')}</p>}
      {selectedKpi==='jobs'?<button className="btn btn-secondary" onClick={()=>onNavigate?.('schedule',true)}>{t('navSchedule')} →</button>:
        isApprover&&<button className="btn btn-secondary" onClick={()=>onNavigate?.('review',selectedKpi!=='clocked')}>{selectedKpi==='clocked'?t('navTimeReview'):L('Review issues','Revisar incidencias')} →</button>}
    </section>}
    <section className="card week-summary">
      <div className="row between"><h3>{L('Pay week','Semana de pago')}</h3><span className="muted">{formatShortDate(weekRange.start,lang)} – {formatShortDate(weekRange.end,lang)}</span></div>
      {weeklyTotalHrs>0?<><strong>{weeklyTotalHrs.toFixed(1)} h</strong>
        <div className="week-bars">{dailyHours.map((v,i)=><div key={i}><b>{Number(v.toFixed(1))}</b>
          <i style={{height:Math.max(2,78*v/maxDailyHrs)}} data-empty={!v}/>{dayLabels[i]}</div>)}</div>
        <div className="muted">{weekEntries.filter(e=>e.status==='approved').reduce((n,e)=>n+computeNetHours(e),0).toFixed(1)} h · {t('statusApproved')}</div></>:
        <p className="muted">{L('No completed shifts this week.','Sin turnos finalizados esta semana.')}</p>}
      {isApprover&&pending.length>0&&<button className="btn btn-primary btn-block" onClick={()=>onNavigate?.('review',false)}>{t('navTimeReview')} · {pending.length} {t('statusPending').toLowerCase()}</button>}
    </section>
    <section className="card">
      <div className="row between"><h3>{L('Crew days','Días de trabajo')}</h3><button className="btn btn-secondary" onClick={()=>onNavigate?.('progress')}>{t('navProgress')} →</button></div>
      {!progressJobs.length&&<p className="muted">{L('No planned days or finished shifts on active jobs.','Sin días previstos ni turnos finalizados.')}</p>}
      {progressJobs.map(j=><div key={j.label} className="metric-line"><strong>{j.label}</strong>
        <div className="muted">{j.actual} {L('days','días')} · {j.planned?j.planned+' '+L('planned','previstos'):L('No target set','Sin meta')}</div>
        {!!j.planned&&<progress className={j.actual>j.planned?'over':''} value={Math.min(j.actual,j.planned)} max={j.planned}/>}</div>)}
    </section>
    {isApprover&&<section className="card">
      <div className="row between"><h3>{L('Estimated margin','Margen estimado')}</h3><button className="btn btn-secondary" onClick={()=>onNavigate?.('margin')}>{t('navMargin')} →</button></div>
      <p className="muted">{L('Target 30% · Based on recorded costs','Meta 30% · Según gastos registrados')}</p>
      {marginJobs.map(j=><div className="metric-line" key={j.label}><strong>{j.label}</strong>
        <div className={j.incomplete||j.pct<30?'late':'muted'}>{j.incomplete?L('Check missing costs or hours','Revisar gastos u horas'):j.pct+'%'}</div></div>)}
    </section>}
  </div>;
};
