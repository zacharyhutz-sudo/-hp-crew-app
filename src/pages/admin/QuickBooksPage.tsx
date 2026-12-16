import React, { useEffect, useState, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { Profile } from '../../types/database';
import { todayNY, getPayWeekRange } from '../../lib/dates';

export const QuickBooksPage: React.FC = () => {
  const { session } = useAuth();
  const range = getPayWeekRange(todayNY());
  const [checking,check]=useState(true);
  const [status, setStatus] = useState<any>(null);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [qboWorkers, setQboWorkers] = useState<{ key: string; name: string }[]>([]);
  const [qboEstimates, setQboEstimates] = useState<any[]>([]);
  const [estCounts, setEstCounts] = useState<Record<string, number> | null>(null);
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
    check(true);
    const [pRes, sRes] = await Promise.all([
      supabase.from('profiles').select('*').order('full_name'),
      callQbo('qbo-sync', { action: 'status' }).catch(() => null)
    ]);
    setProfiles((pRes.data as Profile[]) || []);
    setStatus(sRes);check(false);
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
        const counts = Object.entries(res.statusCounts || {}).map(([k, v]) => `${k}: ${v}`).join(', ');
        setMsg(`Scanned ${res.scanned} QBO estimates (${counts || 'none'}). Imported ${res.imported} of ${res.found} matching.`);
        if (res.errors?.length) setErr(res.errors.join(' | '));
      } else if (action === 'list_estimates') {
        setQboEstimates(res.estimates || []);
        setEstCounts(res.statusCounts || {});
        setMsg(`Loaded ${(res.estimates || []).length} recent QuickBooks estimates.`);
      } else if (action === 'import_selected_estimate') {
        setMsg(res.imported ? 'Estimate imported into Jobs.' : (res.errors?.[0] || 'Could not import estimate.'));
      } else if (action === 'pull_vendors_and_employees') {
        setQboWorkers(res.workers || []);
        setMsg(`Loaded ${(res.workers || []).length} active QuickBooks Vendors (Subcontractors) & Employees.`);
      } else if (action === 'push_approved_time') {
        setMsg(`Pushed ${res.pushed} approved shifts to QBO TimeActivity (${res.skipped} skipped — map crew to QBO Vendor below).`);
        if (res.errors?.length) setErr(res.errors.join(' | '));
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

  const saveWorkerMapping = async (profileId: string, qboRef: string) => {
    await supabase.from('profiles').update({ qbo_employee_id: qboRef || null }).eq('id', profileId);
    await load();
  };

  return (
    <div>
      <div className="card">
        <div className="row between" style={{ marginBottom: 10 }}>
          <h2 style={{ margin: 0 }}>QuickBooks Online Sync</h2>
          <span className={`badge ${status?.connected ? 'badge-green' : 'badge-warn'}`}>
            {checking?'Checking…':!status?'Status unavailable':status.connected?`Connected (${status.environment})`:'Not connected'}
          </span>
        </div>
        {!status&&!checking&&<button className="btn btn-secondary" onClick={load}>Check connection again</button>}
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
                Pull Accepted Estimates
              </button>
              <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => runAction('list_estimates')}>
                Browse QBO Estimates
              </button>
              <button type="button" className="btn btn-danger" disabled={busy} onClick={() => { if (window.confirm('Disconnect QuickBooks Online?')) runAction('disconnect'); }}>
                Disconnect
              </button>
            </>
          )}
        </div>
      </div>

      {status?.connected && qboEstimates.length > 0 && (
        <div className="card">
          <h3>Recent QuickBooks Estimates</h3>
          {estCounts && (
            <p className="muted">
              Status breakdown: {Object.entries(estCounts).map(([k, v]) => `${k} (${v})`).join(' · ')}
            </p>
          )}
          {qboEstimates.map((est) => (
            <div key={est.id} className="row between" style={{ padding: '8px 0', borderTop: '1px solid #E2E8F0' }}>
              <div>
                <strong className="mono">#{est.docNumber}</strong> — <strong>{est.customer}</strong>{' '}
                <span className={`badge ${est.status === 'Accepted' ? 'badge-green' : est.status === 'Closed' ? 'badge-gray' : 'badge-warn'}`}>
                  {est.status}
                </span>
                <div className="muted">{est.txnDate} · ${Number(est.total).toLocaleString()}</div>
              </div>
              <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => runAction('import_selected_estimate', { estimateId: est.id })}>
                Import Job
              </button>
            </div>
          ))}
        </div>
      )}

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
                Push Approved Time to QBO
              </button>
              <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => runAction('push_approved_expenses')}>
                Push Approved Expenses
              </button>
            </div>
          </div>

          <div className="card">
            <div className="row between" style={{ marginBottom: 10 }}>
              <h3 style={{ margin: 0 }}>Map Crew to QBO Subcontractor / Vendor</h3>
              <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => runAction('pull_vendors_and_employees')}>
                Load QBO Vendors
              </button>
            </div>
            <p className="muted">Multiple crew members working under the same subcontractor can be mapped to that subcontractor's QBO Vendor; each shift includes the worker's name in the description.</p>
            {profiles.map((p) => (
              <div key={p.id} className="row between" style={{ padding: '8px 0', borderTop: '1px solid #E2E8F0' }}>
                <strong>{p.full_name}</strong>
                {qboWorkers.length > 0 ? (
                  <select
                    value={p.qbo_employee_id || ''}
                    onChange={(e) => saveWorkerMapping(p.id, e.target.value)}
                    style={{ minHeight: 38, borderRadius: 8, padding: '4px 8px', maxWidth: '100%' }}
                  >
                    <option value="">-- Select QBO Vendor / Sub --</option>
                    {qboWorkers.map((qw) => (
                      <option key={qw.key} value={qw.key}>{qw.name}</option>
                    ))}
                  </select>
                ) : (
                  <span className="muted mono">{p.qbo_employee_id || 'Unmapped'}</span>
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
