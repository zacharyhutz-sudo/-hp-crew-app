import React, { useEffect, useState, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { Profile } from '../../types/database';
import { todayNY, getPayWeekRange } from '../../lib/dates';

export const QuickBooksPage: React.FC = () => {
  const { session } = useAuth();
  const range = getPayWeekRange(todayNY());
  const [status, setStatus] = useState<any>(null);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [qboEmployees, setQboEmployees] = useState<{ id: string; name: string }[]>([]);
  const [startDate, setStartDate] = useState(range.start);
  const [endDate, setEndDate] = useState(range.end);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const callQbo = useCallback(async (endpoint: string, body: Record<string, any>) => {
    const res = await fetch(`/api/${endpoint}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session?.access_token}`
      },
      body: JSON.stringify(body)
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || 'Request failed');
    return json;
  }, [session?.access_token]);

  const load = useCallback(async () => {
    const [pRes, sRes] = await Promise.all([
      supabase.from('profiles').select('*').order('full_name'),
      callQbo('qbo-sync', { action: 'status' }).catch(() => null)
    ]);
    setProfiles((pRes.data as Profile[]) || []);
    if (sRes) setStatus(sRes);
  }, [callQbo]);

  useEffect(() => { load(); }, [load]);

  const connect = async () => {
    setBusy(true); setErr(null);
    try {
      const { url } = await callQbo('qbo-connect', {});
      window.location.href = url;
    } catch (e: any) {
      setErr(e.message);
      setBusy(false);
    }
  };

  const runAction = async (action: string, extra: Record<string, any> = {}) => {
    setBusy(true); setMsg(null); setErr(null);
    try {
      const res = await callQbo('qbo-sync', { action, ...extra });
      if (action === 'pull_estimates') {
        setMsg(`Pulled ${res.imported} of ${res.found} accepted QuickBooks estimates into Jobs.`);
      } else if (action === 'pull_employees') {
        setQboEmployees(res.employees || []);
        setMsg(`Loaded ${(res.employees || []).length} active QuickBooks employees.`);
      } else if (action === 'push_approved_time') {
        setMsg(`Pushed ${res.pushed} approved shifts to QBO TimeActivity (${res.skipped} skipped — check employee QBO mapping).`);
      } else if (action === 'push_approved_expenses') {
        setMsg(`Pushed ${res.pushed} approved expenses to QuickBooks.`);
      } else if (action === 'disconnect') {
        setMsg('QuickBooks Online disconnected.');
      }
      await load();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const saveEmployeeMapping = async (profileId: string, qboEmployeeId: string) => {
    await supabase.from('profiles').update({ qbo_employee_id: qboEmployeeId || null }).eq('id', profileId);
    await load();
  };

  return (
    <div>
      <div className="card">
        <div className="row between" style={{ marginBottom: 10 }}>
          <h2 style={{ margin: 0 }}>QuickBooks Online Sync</h2>
          <span className={`badge ${status?.connected ? 'badge-green' : 'badge-warn'}`}>
            {status?.connected ? `Connected (${status.environment})` : 'Not Connected'}
          </span>
        </div>
        {status?.realmId && (
          <p className="muted">Company Realm ID: <span className="mono">{status.realmId}</span> · Accepted Estimates auto-sync every 30 minutes.</p>
        )}
        {msg && <div className="alert alert-ok">{msg}</div>}
        {err && <div className="alert alert-error">{err}</div>}
        <div className="action-row">
          <button type="button" className="btn btn-primary" disabled={busy} onClick={connect}>
            {status?.connected ? 'Reconnect QuickBooks Online' : 'Connect QuickBooks Online'}
          </button>
          {status?.connected && (
            <>
              <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => runAction('pull_estimates')}>
                Pull Accepted Estimates Now
              </button>
              <button type="button" className="btn btn-danger" disabled={busy} onClick={() => { if (window.confirm('Disconnect QuickBooks Online?')) runAction('disconnect'); }}>
                Disconnect
              </button>
            </>
          )}
        </div>
      </div>

      {status?.connected && (
        <>
          <div className="card">
            <h3>Push Approved Time &amp; Expenses</h3>
            <div className="row">
              <div className="field" style={{ flex: 1 }}>
                <label>Start (Saturday)</label>
                <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
              </div>
              <div className="field" style={{ flex: 1 }}>
                <label>End (Friday)</label>
                <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
              </div>
            </div>
            <div className="action-row">
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => runAction('push_approved_time', { start: startDate, end: endDate })}>
                Push Approved Time to QBO Payroll
              </button>
              <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => runAction('push_approved_expenses')}>
                Push Approved Expenses
              </button>
            </div>
          </div>

          <div className="card">
            <div className="row between" style={{ marginBottom: 10 }}>
              <h3 style={{ margin: 0 }}>Map Crew to QuickBooks Employees</h3>
              <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => runAction('pull_employees')}>
                Load QBO Employees
              </button>
            </div>
            {profiles.map((p) => (
              <div key={p.id} className="row between" style={{ padding: '8px 0', borderTop: '1px solid #E2E8F0' }}>
                <strong>{p.full_name}</strong>
                {qboEmployees.length > 0 ? (
                  <select
                    value={p.qbo_employee_id || ''}
                    onChange={(e) => saveEmployeeMapping(p.id, e.target.value)}
                    style={{ minHeight: 38, borderRadius: 8, padding: '4px 8px' }}
                  >
                    <option value="">-- Select QBO Employee --</option>
                    {qboEmployees.map((qe) => (
                      <option key={qe.id} value={qe.id}>{qe.name} (#{qe.id})</option>
                    ))}
                  </select>
                ) : (
                  <span className="muted mono">{p.qbo_employee_id ? `QBO #${p.qbo_employee_id}` : 'Unmapped'}</span>
                )}
              </div>
            ))}
          </div>

          <div className="card">
            <h3>Recent Sync Log</h3>
            {(status.logs || []).length === 0 ? (
              <p className="muted">No sync activity yet.</p>
            ) : (
              (status.logs || []).map((l: any) => (
                <div key={l.id} style={{ padding: '8px 0', borderTop: '1px solid #E2E8F0' }}>
                  <div className="row between">
                    <strong>{l.direction.toUpperCase()} · {l.entity_type}</strong>
                    <span className={`badge ${l.status === 'success' ? 'badge-green' : 'badge-red'}`}>{l.status}</span>
                  </div>
                  <div className="muted mono">Local: {l.local_id} {l.qbo_id ? `→ QBO #${l.qbo_id}` : ''}</div>
                  {l.error_message && <div style={{ color: '#B91C1C', fontSize: 13 }}>{l.error_message}</div>}
                </div>
              ))
            )}
          </div>
        </>
      )}
    </div>
  );
};
