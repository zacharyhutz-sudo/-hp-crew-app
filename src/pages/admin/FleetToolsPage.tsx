import React, { useEffect, useState, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import { todayNY, shiftDate } from '../../lib/dates';

export const FleetToolsPage = ({equipment=false}:{equipment?:boolean}) => {
  const [tab, setTab] = useState<'vehicles' | 'tools'>(equipment?'tools':'vehicles');
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [tools, setTools] = useState<any[]>([]);

  // Vehicle form
  const [vName, setVName] = useState('');
  const [vType, setVType] = useState<'truck' | 'van' | 'trailer'>('truck');
  const [plate, setPlate] = useState('');
  const [vin, setVin] = useState('');
  const [mileage, setMileage] = useState('');
  const [tagExp, setTagExp] = useState('');

  // Service log form
  const [logVid, setLogVid] = useState('');
  const [logDesc, setLogDesc] = useState('');
  const [logMi, setLogMi] = useState('');
  const [logCost, setLogCost] = useState('');
  const [isIssue, setIsIssue] = useState(false);

  // Tool / Rental form
  const [tName, setTName] = useState('');
  const [isRental, setIsRental] = useState(false);
  const [tLoc, setTLoc] = useState('');
  const [tAssigned, setTAssigned] = useState('');
  const [tDue, setTDue] = useState('');

  const load = useCallback(async () => {
    const [vRes, lRes, tRes] = await Promise.all([
      supabase.from('vehicles').select('*').order('name'),
      supabase.from('vehicle_service_logs').select('*, vehicles(name)').order('service_date', { ascending: false }).limit(25),
      supabase.from('equipment_checkouts').select('*').order('status', { ascending: true }).order('return_due_at', { ascending: true })
    ]);
    setVehicles(vRes.data || []);
    setLogs(lRes.data || []);
    setTools(tRes.data || []);
  }, []);

  useEffect(() => { load(); }, [load]);

  const today = todayNY();
  const soon = shiftDate(today, 30);

  return (
    <div>
      <div className="sub-tabs">
        <button type="button" className={`sub-tab-btn ${tab === 'vehicles' ? 'active' : ''}`} onClick={() => setTab('vehicles')}>Vehicles &amp; Tags</button>
        <button type="button" className={`sub-tab-btn ${tab === 'tools' ? 'active' : ''}`} onClick={() => setTab('tools')}>Equipment &amp; Rentals</button>
      </div>

      {tab === 'vehicles' ? (
        <>
          {[...vehicles].sort((a,b)=>(a.tag_expires_at||'9999').localeCompare(b.tag_expires_at||'9999')).map((v) => {
            const tagExpired = v.tag_expires_at && v.tag_expires_at < today;
            const tagSoon = v.tag_expires_at && !tagExpired && v.tag_expires_at <= soon;
            return (
              <div className="card" key={v.id}>
                <div className="row between">
                  <div>
                    <strong>{v.name}</strong> ({v.vehicle_type}) · <span className="mono">{v.plate_number || 'No plate'}</span>
                    <div className="muted">VIN: {v.vin || '—'} · Mileage: {v.current_mileage?.toLocaleString() || 0}</div>
                    <div className="row" style={{ marginTop: 6 }}>
                      {v.tag_expires_at && (
                        <span className={`badge ${tagExpired ? 'badge-red' : tagSoon ? 'badge-warn' : 'badge-green'}`}>
                          Tag exp: {v.tag_expires_at}
                        </span>
                      )}
                      <button type="button" className="btn btn-secondary btn-sm" onClick={async () => {
                        await supabase.from('vehicles').update({ decal_confirmed: !v.decal_confirmed }).eq('id', v.id);
                        await load();
                      }}>
                        {v.decal_confirmed ? 'Decal Confirmed ✓' : 'Confirm Decal'}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}

          <details className="card fold"><summary>Add Vehicle or Trailer</summary>
            <form onSubmit={async (e) => {
              e.preventDefault();
              if (!vName.trim()) return;
              await supabase.from('vehicles').insert({
                name: vName.trim(), vehicle_type: vType, plate_number: plate.trim() || null,
                vin: vin.trim() || null, current_mileage: parseInt(mileage, 10) || 0, tag_expires_at: tagExp || null
              });
              setVName(''); setPlate(''); setVin(''); setMileage(''); setTagExp('');
              await load();
            }}>
              <div className="row">
                <div className="field" style={{ flex: 2 }}><label>Name</label><input value={vName} onChange={(e) => setVName(e.target.value)} placeholder="F-250 White #1" required /></div>
                <div className="field" style={{ flex: 1 }}>
                  <label>Type</label>
                  <select value={vType} onChange={(e) => setVType(e.target.value as any)}>
                    <option value="truck">Truck</option>
                    <option value="van">Van</option>
                    <option value="trailer">Trailer</option>
                  </select>
                </div>
              </div>
              <div className="row">
                <div className="field" style={{ flex: 1 }}><label>Plate</label><input value={plate} onChange={(e) => setPlate(e.target.value)} /></div>
                <div className="field" style={{ flex: 2 }}><label>VIN</label><input value={vin} onChange={(e) => setVin(e.target.value)} /></div>
              </div>
              <div className="row">
                <div className="field" style={{ flex: 1 }}><label>Mileage</label><input type="number" value={mileage} onChange={(e) => setMileage(e.target.value)} /></div>
                <div className="field" style={{ flex: 1 }}><label>Tag Expiration</label><input type="date" value={tagExp} onChange={(e) => setTagExp(e.target.value)} /></div>
              </div>
              <button type="submit" className="btn btn-primary">Add Vehicle</button>
            </form></details>

          <details className="card fold"><summary>Log Service or Driver-Reported Issue</summary>
            <form onSubmit={async (e) => {
              e.preventDefault();
              if (!logVid || !logDesc.trim()) return;
              await supabase.from('vehicle_service_logs').insert({
                vehicle_id: logVid, description: logDesc.trim(),
                mileage: logMi ? parseInt(logMi, 10) : null,
                cost: logCost ? parseFloat(logCost) : null,
                is_driver_issue: isIssue,
                status: isIssue ? 'open_issue' : 'completed'
              });
              setLogDesc(''); setLogMi(''); setLogCost(''); setIsIssue(false);
              await load();
            }}>
              <div className="row">
                <div className="field" style={{ flex: 1 }}>
                  <label>Vehicle</label>
                  <select value={logVid} onChange={(e) => setLogVid(e.target.value)} required>
                    <option value="">--</option>
                    {vehicles.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                  </select>
                </div>
                <div className="field" style={{ flex: 1 }}><label>Mileage</label><input type="number" value={logMi} onChange={(e) => setLogMi(e.target.value)} /></div>
                <div className="field" style={{ flex: 1 }}><label>Cost ($)</label><input type="number" step="0.01" value={logCost} onChange={(e) => setLogCost(e.target.value)} /></div>
              </div>
              <div className="field"><label>Repair / Issue Description</label><input value={logDesc} onChange={(e) => setLogDesc(e.target.value)} required /></div>
              <div className="row between">
                <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <input type="checkbox" checked={isIssue} onChange={(e) => setIsIssue(e.target.checked)} style={{ width: 20, height: 20 }} />
                  Open driver-reported issue
                </label>
                <button type="submit" className="btn btn-primary">Save Log</button>
              </div>
            </form>
            {logs.map((l) => (
              <div key={l.id} style={{ padding: '8px 0', borderTop: '1px solid #E2E8F0', marginTop: 10 }}>
                <strong>{l.vehicles?.name}</strong> ({l.service_date}) — {l.description} {l.cost ? `· $${Number(l.cost).toFixed(2)}` : ''}
                {l.status === 'open_issue' && <span className="badge badge-red" style={{ marginLeft: 8 }}>Open Issue</span>}
              </div>
            ))}
          </details>
        </>
      ) : (
        <>
          <details className="card fold"><summary>Check out tool, trailer, or rental</summary>
            <form onSubmit={async (e) => {
              e.preventDefault();
              if (!tName.trim()) return;
              await supabase.from('equipment_checkouts').insert({
                item_name: tName.trim(), is_rental: isRental,
                location_note: tLoc.trim() || null, assigned_to: tAssigned.trim() || null, return_due_at: tDue || null
              });
              setTName(''); setIsRental(false); setTLoc(''); setTAssigned(''); setTDue('');
              await load();
            }}>
              <div className="row">
                <div className="field" style={{ flex: 2 }}><label>Tool / Equipment</label><input value={tName} onChange={(e) => setTName(e.target.value)} placeholder="Tile Wet Saw / Dump Trailer" required /></div>
                <div className="field" style={{ flex: 1 }}><label>Return Due</label><input type="date" value={tDue} onChange={(e) => setTDue(e.target.value)} /></div>
              </div>
              <div className="row">
                <div className="field" style={{ flex: 1 }}><label>Jobsite / Location</label><input value={tLoc} onChange={(e) => setTLoc(e.target.value)} /></div>
                <div className="field" style={{ flex: 1 }}><label>Assigned Person</label><input value={tAssigned} onChange={(e) => setTAssigned(e.target.value)} /></div>
              </div>
              <div className="row between">
                <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <input type="checkbox" checked={isRental} onChange={(e) => setIsRental(e.target.checked)} style={{ width: 20, height: 20 }} />
                  Paid rental (flag overdue charges)
                </label>
                <button type="submit" className="btn btn-primary">Check Out</button>
              </div>
            </form></details>

          {[...tools].sort((a,b)=>Number(b.status==='checked_out'&&!!b.return_due_at&&b.return_due_at<today)-Number(a.status==='checked_out'&&!!a.return_due_at&&a.return_due_at<today)).map((it) => {
            const overdue = it.status === 'checked_out' && it.return_due_at && it.return_due_at < today;
            return (
              <div className="card" key={it.id} style={overdue ? { borderColor: '#B91C1C', borderWidth: 2 } : undefined}>
                <div className="row between">
                  <div>
                    <strong>{it.item_name}</strong> {it.is_rental && <span className="badge badge-warn">Rental</span>} {overdue && <span className="badge badge-red">OVERDUE</span>}
                    <div className="muted">Location: {it.location_note || '—'} · Assigned: {it.assigned_to || '—'} · Due: {it.return_due_at || '—'}</div>
                  </div>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={async () => {
                    await supabase.from('equipment_checkouts').update({ status: it.status === 'checked_out' ? 'returned' : 'checked_out' }).eq('id', it.id);
                    await load();
                  }}>
                    {it.status === 'checked_out' ? 'Mark Returned' : 'Check Out Again'}
                  </button>
                </div>
              </div>
            );
          })}
        </>
      )}
    </div>
  );
};
