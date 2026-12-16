import React, { useEffect, useState, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useLang } from '../../i18n/LanguageContext';
import { AppTab } from '../../components/Sidebar';
import { todayNY, shiftDate, getPayWeekRange, formatTimeNY, formatElapsed, computeNetHours } from '../../lib/dates';
import { Assignment, TimeEntry, CorrectionRequest, Job, WorkOrder, Expense, LaborRate } from '../../types/database';

interface OverviewPageProps {
  onNavigate?: (tab: AppTab, issues?: boolean) => void;
}

type KpiPanel = 'jobs' | 'clocked' | 'missing' | 'corrections' | null;

export const OverviewPage: React.FC<OverviewPageProps> = ({ onNavigate }) => {
  const { profile } = useAuth();
  const { lang, t } = useLang();
  const isApprover = profile?.role === 'approver';

  const [selectedKpi, setSelectedKpi] = useState<KpiPanel>(null);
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
      supabase.from('time_entries').select('id, work_date, clock_in_at, clock_out_at, time_breaks(*)').gte('work_date', weekRange.start).lte('work_date', weekRange.end),
      supabase.from('jobs').select('*').eq('status', 'active').order('job_number'),
      supabase.from('open_decisions').select('id', { count: 'exact', head: true }).eq('status', 'open').eq('blocks_tomorrow', true),
      supabase.from('subcontractor_certificates').select('id, expires_at').lte('expires_at', soon30),
      supabase.from('vehicles').select('id, tag_expires_at').eq('is_active', true).lte('tag_expires_at', soon30),
      supabase.from('equipment_checkouts').select('id').eq('status', 'checked_out').lt('return_due_at', today),
      supabase.from('time_entries').select('id, employee_id, job_id, clock_in_at, clock_out_at, status, time_breaks(*)'),
      supabase.from('work_orders').select('id, job_id, agreed_amount'),
      isApprover ? supabase.from('expenses').select('id, job_id, amount_cents, status') : Promise.resolve({ data: [] }),
      isApprover ? supabase.from('labor_rates').select('*') : Promise.resolve({ data: [] })
    ]);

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

  const clockedInToday = openEntries.filter((e) => e.work_date === today);
  const missingClockOuts = openEntries.filter((e) => e.work_date < today);

  const toggleKpi = (panel: KpiPanel) => {
    setSelectedKpi((prev) => (prev === panel ? null : panel));
  };

  // --- Chart 1: Current Pay Week Hours by Day (Sat -> Fri) ---
  const dayLabels = ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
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
      label: `#${j.job_number} ${j.title}`.slice(0, 22),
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
            label: `#${j.job_number} ${j.title}`.slice(0, 20),
            pct: Math.max(-20, Math.min(100, pct))
          };
        })
        .slice(0, 6)
    : [];

  const hasAlerts = blockingDecisions > 0 || coiAlerts > 0 || tagAlerts > 0 || overdueRentals > 0 || (isApprover && pendingExpenses > 0);

  return (
    <div>
      <h2 style={{ margin: '0 0 12px', fontSize: 21 }}>{t('overviewTitle')} ({today})</h2>

      {/* 4 Interactive KPI Boxes */}
      <div className="kpi-grid">
        <button type="button" className={`kpi-card ${selectedKpi === 'jobs' ? 'active' : ''}`} onClick={() => toggleKpi('jobs')}>
          <div className="muted">{t('todaysJobs')}</div>
          <div className="kpi-num">{todaysAssignments.length}</div>
          <div className="kpi-hint">{selectedKpi === 'jobs' ? (lang==='es'?'Ocultar ▲':'Hide details ▲') : (lang==='es'?'Ver detalles ▼':'Tap for details ▼')}</div>
        </button>

        <button type="button" className={`kpi-card ${selectedKpi === 'clocked' ? 'active' : ''}`} onClick={() => toggleKpi('clocked')}>
          <div className="muted">{t('clockedInNow')}</div>
          <div className="kpi-num" style={{ color: '#1D6FA5' }}>{clockedInToday.length}</div>
          <div className="kpi-hint">{selectedKpi === 'clocked' ? (lang==='es'?'Ocultar ▲':'Hide details ▲') : (lang==='es'?'Ver detalles ▼':'Tap for details ▼')}</div>
        </button>

        <button type="button" className={`kpi-card ${selectedKpi === 'missing' ? 'active' : ''}`} onClick={() => toggleKpi('missing')}>
          <div className="muted">{t('missingClockOuts')}</div>
          <div className="kpi-num" style={{ color: missingClockOuts.length ? '#B91C1C' : '#0F172A' }}>{missingClockOuts.length}</div>
          <div className="kpi-hint">{selectedKpi === 'missing' ? (lang==='es'?'Ocultar ▲':'Hide details ▲') : (lang==='es'?'Ver detalles ▼':'Tap for details ▼')}</div>
        </button>

        <button type="button" className={`kpi-card ${selectedKpi === 'corrections' ? 'active' : ''}`} onClick={() => toggleKpi('corrections')}>
          <div className="muted">{t('openCorrections')}</div>
          <div className="kpi-num" style={{ color: corrections.length ? '#B45309' : '#0F172A' }}>{corrections.length}</div>
          <div className="kpi-hint">{selectedKpi === 'corrections' ? (lang==='es'?'Ocultar ▲':'Hide details ▲') : (lang==='es'?'Ver detalles ▼':'Tap for details ▼')}</div>
        </button>
      </div>

      {/* Expandable KPI Drill-Down Panel */}
      {selectedKpi === 'jobs' && (
        <div className="card view-animate" style={{ borderColor: '#4B9CD3' }}>
          <div className="row between" style={{ marginBottom: 10 }}>
            <h3 style={{ margin: 0 }}>{t('todaysJobs')}</h3>
            {onNavigate && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => onNavigate('schedule')}>Open Schedule →</button>
            )}
          </div>
          {todaysAssignments.length === 0 ? (
            <p className="muted">No crew assignments scheduled for today.</p>
          ) : (
            todaysAssignments.map((a) => (
              <div key={a.id} className="row between" style={{ padding: '8px 0', borderTop: '1px solid #E2E8F0' }}>
                <div>
                  <strong>{a.profiles?.full_name}</strong> → #{a.jobs?.job_number} {a.jobs?.title}
                  <div className="muted">{a.start_time || '—'} – {a.end_time || '—'} · {a.jobs?.address}</div>
                </div>
                <span className={`badge ${a.acknowledged_at ? 'badge-green' : 'badge-gray'}`}>
                  {a.acknowledged_at ? t('acknowledged') : t('notAcknowledged')}
                </span>
              </div>
            ))
          )}
        </div>
      )}

      {selectedKpi === 'clocked' && (
        <div className="card view-animate" style={{ borderColor: '#4B9CD3' }}>
          <h3>{t('clockedInNow')}</h3>
          {clockedInToday.length === 0 ? (
            <p className="muted">No workers are currently clocked in.</p>
          ) : (
            clockedInToday.map((e) => {
              const onBreak = e.time_breaks?.some((b) => !b.break_end_at);
              return (
                <div key={e.id} className="row between" style={{ padding: '8px 0', borderTop: '1px solid #E2E8F0' }}>
                  <div>
                    <strong>{e.profiles?.full_name}</strong> — {e.jobs ? `#${e.jobs.job_number} ${e.jobs.title}` : 'General / Unassigned'}
                    <div className="muted">In: {formatTimeNY(e.clock_in_at, lang)} · Elapsed: <strong className="mono">{formatElapsed(e.clock_in_at, e.time_breaks)}</strong></div>
                  </div>
                  <span className={`badge ${onBreak ? 'badge-warn' : 'badge-green'}`}>{onBreak ? 'On Break' : 'Active'}</span>
                </div>
              );
            })
          )}
        </div>
      )}

      {selectedKpi === 'missing' && (
        <div className="card view-animate" style={{ borderColor: '#B91C1C' }}>
          <div className="row between" style={{ marginBottom: 10 }}>
            <h3 style={{ margin: 0 }}>{t('missingClockOuts')}</h3>
            {isApprover && onNavigate && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => onNavigate('review',true)}>{lang==='es'?'Revisar incidencias':'Review issues'} →</button>
            )}
          </div>
          {missingClockOuts.length === 0 ? (
            <p className="muted">No missing clock-outs from prior days.</p>
          ) : (
            missingClockOuts.map((e) => (
              <div key={e.id} style={{ padding: '8px 0', borderTop: '1px solid #E2E8F0' }}>
                <strong>{e.profiles?.full_name}</strong> — {e.work_date} ({e.jobs ? `#${e.jobs.job_number} ${e.jobs.title}` : 'General / Unassigned'})
              </div>
            ))
          )}
        </div>
      )}

      {selectedKpi === 'corrections' && (
        <div className="card view-animate" style={{ borderColor: '#B45309' }}>
          <div className="row between" style={{ marginBottom: 10 }}>
            <h3 style={{ margin: 0 }}>{t('openCorrections')}</h3>
            {isApprover && onNavigate && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => onNavigate('review',true)}>{lang==='es'?'Revisar incidencias':'Review issues'} →</button>
            )}
          </div>
          {corrections.length === 0 ? (
            <p className="muted">No open correction requests.</p>
          ) : (
            corrections.map((c) => (
              <div key={c.id} className="row between" style={{ padding: '8px 0', borderTop: '1px solid #E2E8F0' }}>
                <div><strong>{c.profiles?.full_name}</strong>: {c.reason}</div>
                {isApprover && (
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => onNavigate?.('review',true)}>{lang==='es'?'Revisar':'Review'}</button>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* Needs Attention Operations Alert Strip */}
      {hasAlerts && (
        <div className="alert-strip">
          {blockingDecisions > 0 && (
            <button type="button" className="alert-pill" onClick={() => onNavigate?.('execution')}>
              {blockingDecisions} decision{blockingDecisions > 1 ? 's' : ''} blocking tomorrow →
            </button>
          )}
          {coiAlerts > 0 && (
            <button type="button" className="alert-pill" onClick={() => onNavigate?.('subs')}>
              {coiAlerts} expiring/expired COI{coiAlerts > 1 ? 's' : ''} →
            </button>
          )}
          {overdueRentals > 0 && (
            <button type="button" className="alert-pill" onClick={() => onNavigate?.('fleet')}>
              {overdueRentals} overdue rental{overdueRentals > 1 ? 's' : ''} →
            </button>
          )}
          {tagAlerts > 0 && (
            <button type="button" className="alert-pill warn" onClick={() => onNavigate?.('fleet')}>
              {tagAlerts} vehicle tag{tagAlerts > 1 ? 's' : ''} expiring →
            </button>
          )}
          {isApprover && pendingExpenses > 0 && (
            <button type="button" className="alert-pill warn" onClick={() => onNavigate?.('expenses')}>
              {pendingExpenses} receipt{pendingExpenses > 1 ? 's' : ''} to review →
            </button>
          )}
        </div>
      )}

      {/* Chart 1: Current Pay Week Crew Hours (Sat -> Fri) */}
      <div className="card">
        <div className="row between" style={{ marginBottom: 8 }}>
          <h3 style={{ margin: 0 }}>Pay Week Hours ({weekRange.start} – {weekRange.end})</h3>
          <strong style={{ color: '#1D6FA5' }}>{weeklyTotalHrs.toFixed(1)} hrs total</strong>
        </div>
        <svg viewBox="0 0 560 200" width="100%" role="img" aria-label="Bar chart of crew hours logged Saturday through Friday">
          <line x1="20" y1="164" x2="540" y2="164" stroke="#CBD5E1" strokeWidth="1.5" />
          {dailyHours.map((hrs, idx) => {
            const x = 36 + idx * 72;
            const barH = Math.round((hrs / maxDailyHrs) * 124);
            const y = 164 - barH;
            return (
              <g key={dayLabels[idx]}>
                <rect x={x} y={y} width="42" height={Math.max(barH, hrs > 0 ? 4 : 0)} rx="6" fill={hrs > 0 ? '#4B9CD3' : '#E2E8F0'} />
                <text x={x + 21} y={y - 6} textAnchor="middle" fontSize="12.5" fontWeight="700" fill="#0F172A">
                  {hrs > 0 ? hrs.toFixed(1) : '0'}
                </text>
                <text x={x + 21} y="184" textAnchor="middle" fontSize="13" fontWeight="600" fill="#475569">
                  {dayLabels[idx]}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Chart 2: Planned vs Actual Crew Days by Active Job */}
      {progressJobs.length > 0 && (
        <div className="card">
          <div className="row between" style={{ marginBottom: 8 }}>
            <h3 style={{ margin: 0 }}>Actual vs. Planned Crew Days</h3>
            {onNavigate && <button type="button" className="btn btn-secondary btn-sm" onClick={() => onNavigate('progress')}>Progress →</button>}
          </div>
          <svg viewBox={`0 0 560 ${32 + progressJobs.length * 46}`} width="100%" role="img" aria-label="Horizontal comparison of actual versus planned crew days per job">
            {progressJobs.map((j, idx) => {
              const y = 14 + idx * 46;
              const maxDays = Math.max(5, ...progressJobs.map((p) => Math.max(p.planned, p.actual)));
              const actW = Math.round((j.actual / maxDays) * 280);
              const planX = 185 + Math.round((j.planned / maxDays) * 280);
              const over = j.planned > 0 && j.actual > j.planned;
              return (
                <g key={j.label}>
                  <text x="175" y={y + 18} textAnchor="end" fontSize="13" fontWeight="600" fill="#0F172A">{j.label}</text>
                  <rect x="185" y={y + 4} width="280" height="18" rx="5" fill="#E2E8F0" />
                  <rect x="185" y={y + 4} width={Math.max(actW, j.actual > 0 ? 4 : 0)} height="18" rx="5" fill={over ? '#B91C1C' : '#1D6FA5'} />
                  {j.planned > 0 && (
                    <line x1={planX} y1={y} x2={planX} y2={y + 26} stroke="#0B2545" strokeWidth="2" strokeDasharray="3 2" />
                  )}
                  <text x="474" y={y + 18} fontSize="12.5" fontWeight="700" fill={over ? '#B91C1C' : '#0F172A'}>
                    {j.actual}d / {j.planned || '—'}d
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      )}

      {/* Chart 3: Job Margin vs 30% Target (Approvers Only) */}
      {isApprover && marginJobs.length > 0 && (
        <div className="card">
          <div className="row between" style={{ marginBottom: 8 }}>
            <h3 style={{ margin: 0 }}>Job Margin vs. 30% Target</h3>
            {onNavigate && <button type="button" className="btn btn-secondary btn-sm" onClick={() => onNavigate('margin')}>30% Margin →</button>}
          </div>
          <svg viewBox={`0 0 560 ${44 + marginJobs.length * 44}`} width="100%" role="img" aria-label="Horizontal chart of job profit margins against the 30 percent target">
            {/* 30% Target Line (scale 0..100% mapped onto 280px starting at x=185) */}
            <line x1={185 + 84} y1="10" x2={185 + 84} y2={26 + marginJobs.length * 44} stroke="#0B2545" strokeWidth="1.8" strokeDasharray="4 3" />
            <text x={185 + 84} y={40 + marginJobs.length * 44} textAnchor="middle" fontSize="12" fontWeight="700" fill="#0B2545">30% Target</text>
            {marginJobs.map((m, idx) => {
              const y = 14 + idx * 44;
              const barW = Math.max(4, Math.round((Math.max(0, m.pct) / 100) * 280));
              const below = m.pct < 30;
              return (
                <g key={m.label}>
                  <text x="175" y={y + 16} textAnchor="end" fontSize="13" fontWeight="600" fill="#0F172A">{m.label}</text>
                  <rect x="185" y={y + 3} width="280" height="18" rx="5" fill="#E2E8F0" />
                  <rect x="185" y={y + 3} width={barW} height="18" rx="5" fill={below ? '#B91C1C' : '#4B9CD3'} />
                  <text x="474" y={y + 17} fontSize="12.5" fontWeight="700" fill={below ? '#B91C1C' : '#1D6FA5'}>
                    {m.pct.toFixed(1)}%
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      )}
    </div>
  );
};
