import React, { useEffect, useState, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import { Job, Profile, TimeEntry, WorkOrder, Expense, LaborRate } from '../../types/database';
import { computeNetHours } from '../../lib/dates';

const TARGET_MARGIN = 30;

export const ProfitabilityPage: React.FC = () => {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [rates, setRates] = useState<Record<string, number>>({});
  const [entries, setEntries] = useState<TimeEntry[]>([]);
  const [workOrders, setWorkOrders] = useState<WorkOrder[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [jRes, pRes, rRes, tRes, wRes, eRes] = await Promise.all([
      supabase.from('jobs').select('*').eq('status', 'active').order('job_number'),
      supabase.from('profiles').select('*').eq('is_active', true).order('full_name'),
      supabase.from('labor_rates').select('*'),
      supabase.from('time_entries').select('id, employee_id, job_id, clock_in_at, clock_out_at, status, time_breaks(*)'),
      supabase.from('work_orders').select('id, job_id, agreed_amount'),
      supabase.from('expenses').select('id, job_id, amount_cents, status')
    ]);
    setJobs((jRes.data as Job[]) || []);
    setProfiles((pRes.data as Profile[]) || []);
    const rateMap: Record<string, number> = {};
    for (const r of (rRes.data as LaborRate[]) || []) {
      rateMap[r.employee_id] = Number(r.hourly_cost || 0);
    }
    setRates(rateMap);
    setEntries((tRes.data as TimeEntry[]) || []);
    setWorkOrders((wRes.data as WorkOrder[]) || []);
    setExpenses((eRes.data as Expense[]) || []);
  }, []);

  useEffect(() => { load(); }, [load]);

  const saveRate = async (employeeId: string, val: string) => {
    const num = Math.max(0, parseFloat(val) || 0);
    setRates((prev) => ({ ...prev, [employeeId]: num }));
    await supabase.from('labor_rates').upsert({
      employee_id: employeeId,
      hourly_cost: num,
      updated_at: new Date().toISOString()
    });
    setSavedMsg('Hourly rate saved.');
  };

  const updateContract = async (jobId: string, val: string) => {
    const num = Math.max(0, parseFloat(val) || 0);
    await supabase.from('jobs').update({ contract_amount: num }).eq('id', jobId);
    await load();
  };

  return (
    <div>
      <div className="card">
        <h2>Job Profitability vs. 30% Margin Target</h2>
        <p className="muted" style={{ marginBottom: 14 }}>Owner-only view. Contract totals pull automatically from QuickBooks Online Accepted Estimates (or can be edited below).</p>

        {jobs.map((j) => {
          const contract = Number(j.contract_amount || 0);
          const laborCost = entries
            .filter((e) => e.job_id === j.id)
            .reduce((sum, e) => sum + computeNetHours(e) * (rates[e.employee_id] || 0), 0);
          const subCost = workOrders
            .filter((w) => w.job_id === j.id)
            .reduce((sum, w) => sum + Number(w.agreed_amount || 0), 0);
          const expCost = expenses
            .filter((ex) => ex.job_id === j.id && ex.status !== 'rejected')
            .reduce((sum, ex) => sum + ex.amount_cents / 100, 0);

          const totalCost = laborCost + subCost + expCost;
          const incomplete=!totalCost||entries.some(e=>e.job_id===j.id&&(!e.clock_out_at||!rates[e.employee_id]));
          const profit = contract - totalCost;
          const marginPct = contract > 0 ? (profit / contract) * 100 : null;
          const belowTarget = marginPct !== null && marginPct < TARGET_MARGIN;

          return (
            <div key={j.id} style={{ padding: '14px 0', borderTop: '1px solid #E2E8F0' }}>
              <div className="row between">
                <div>
                  <strong className="mono">#{j.job_number}</strong> — <strong>{j.title}</strong>
                  <div className="muted">
                    Labor: ${laborCost.toFixed(0)} · Subs: ${subCost.toFixed(0)} · Expenses: ${expCost.toFixed(0)} · Total Cost: <strong>${totalCost.toFixed(0)}</strong>
                  </div>
                </div>
                <div>
                  {contract>0&&incomplete?<span className="badge badge-warn">Check costs, rates and hours</span>:marginPct === null ? (
                    <span className="badge badge-gray">Set Contract $</span>
                  ) : (
                    <span className={`badge ${belowTarget ? 'badge-red' : 'badge-green'}`}>
                      {marginPct.toFixed(1)}% ({belowTarget ? 'Below 30%' : 'On Target'})
                    </span>
                  )}
                </div>
              </div>
              <div className="row" style={{ marginTop: 8 }}>
                <span className="muted">Contract ($):</span>
                <input
                  type="number"
                  step="100"
                  defaultValue={contract || ''}
                  placeholder="Enter contract $"
                  onBlur={(e) => updateContract(j.id, e.target.value)}
                  style={{ width: 150, minHeight: 36, padding: '4px 8px', borderRadius: 8, border: '1px solid #CBD5E1' }}
                />
                {!incomplete && contract > 0 && <span className="muted">Est. Profit: <strong>${profit.toFixed(0)}</strong></span>}
              </div>
            </div>
          );
        })}
      </div>

      <div className="card">
        <h3>Internal Hourly Labor Cost (Owner Only)</h3>
        {savedMsg && <div className="alert alert-ok">{savedMsg}</div>}
        {profiles.map((p) => (
          <div key={p.id} className="row between" style={{ padding: '8px 0', borderTop: '1px solid #E2E8F0' }}>
            <strong>{p.full_name}</strong>
            <div className="row">
              <span className="muted">$/hr:</span>
              <input
                type="number"
                step="1"
                min="0"
                defaultValue={rates[p.id] ?? ''}
                placeholder="35"
                onBlur={(e) => saveRate(p.id, e.target.value)}
                style={{ width: 110, minHeight: 38, padding: '4px 8px', borderRadius: 8, border: '1px solid #CBD5E1' }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
