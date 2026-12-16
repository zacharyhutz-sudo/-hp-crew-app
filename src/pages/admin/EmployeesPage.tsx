import React, { useEffect, useState, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useLang } from '../../i18n/LanguageContext';
import { Profile, UserRole } from '../../types/database';
import { formatPhoneDisplay } from '../../lib/phoneAuth';

export const EmployeesPage: React.FC = () => {
  const { session } = useAuth();
  const { t } = useLang();
  const [search,find]=useState('');
  const [status,filter]=useState('active');
  const [reset,setReset]=useState('');
  const [newPin,setNewPin]=useState('');
  const [saving,setSaving]=useState(false);
  const [users, setUsers] = useState<Profile[]>([]);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [role, setRole] = useState<UserRole>('employee');
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase.from('profiles').select('*').order('full_name');
    setUsers((data as Profile[]) || []);
  }, []);

  useEffect(() => { load(); }, [load]);

  const callAdminApi = async (endpoint: string, body: Record<string, any>) => {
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
  };

  const addUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      await callAdminApi('admin-users', { action: 'create', fullName, phone, pin, role });
      setFullName(''); setPhone(''); setPin(''); setRole('employee');
      setMsg('Account created.');
      await load();
    } catch (err: any) {
      setMsg(err.message);
    }
  };

  const sendMagicLink = async (u: Profile) => {
    try {
      const { link } = await callAdminApi('admin-magic-link', { userId: u.id });
      const smsBody = encodeURIComponent(`HP Crew App login link: ${link}`);
      window.location.href = `sms:${u.phone_e164}?&body=${smsBody}`;
    } catch (err: any) {
      setMsg(err.message);
    }
  };

  const resetPin = async (u: Profile) => {
    if(saving||!/^\d{6}$/.test(newPin))return;
    const nextPin=newPin;
    setSaving(true);
    if (!nextPin || nextPin.trim().length < 6) return;
    try {
      await callAdminApi('admin-users', { action: 'reset_pin', userId: u.id, pin: nextPin.trim() });
      setReset('');setNewPin('');
      setMsg(`PIN updated for ${u.full_name}.`);
    } catch (err: any) {
      setMsg(err.message);
    } finally { setSaving(false); }
  };

  const toggleActive = async (u: Profile) => {
    if(!window.confirm((u.is_active?'Deactivate ':'Reactivate ')+u.full_name+'?'))return;
    try {
      await callAdminApi('admin-users', { action: 'toggle_active', userId: u.id, isActive: !u.is_active });
      await load();
    } catch (err: any) {
      setMsg(err.message);
    }
  };

  return (
    <div>
      <h2>{t('navEmployees')}</h2>
      {msg&&<div className="card" role="status">{msg}</div>}
      <details className="card fold"><summary>{t('addEmployee')}</summary>
        <form onSubmit={addUser}>
          <div className="row">
            <div className="field" style={{ flex: 1, minWidth: 160 }}>
              <label>{t('fullName')}</label>
              <input value={fullName} onChange={(e) => setFullName(e.target.value)} required />
            </div>
            <div className="field" style={{ flex: 1, minWidth: 160 }}>
              <label>{t('phoneLabel')}</label>
              <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="706-555-1234" required />
            </div>
          </div>
          <div className="row">
            <div className="field" style={{ flex: 1, minWidth: 140 }}>
              <label>{t('pinLabel')}</label>
              <input type="password" autoComplete="new-password" inputMode="numeric" pattern="[0-9]{6,}" value={pin} onChange={(e) => setPin(e.target.value)} placeholder="6+ digits" required />
            </div>
            <div className="field" style={{ flex: 1, minWidth: 160 }}>
              <label>{t('role')}</label>
              <select value={role} onChange={(e) => setRole(e.target.value as UserRole)}>
                <option value="employee">{t('roleEmployee')}</option>
                <option value="office">{t('roleOffice')}</option>
                <option value="approver">{t('roleApprover')}</option>
              </select>
            </div>
          </div>
          <button type="submit" className="btn btn-primary">{t('addEmployee')}</button>
        </form>
      </details>
      <div className="finder">
        <input type="search" aria-label="Search team" placeholder="Name, role or phone" value={search} onChange={e=>find(e.target.value)}/>
        <select aria-label="Account status" value={status} onChange={e=>filter(e.target.value)}>
          <option value="active">Active</option><option value="inactive">Inactive</option><option value="all">Everyone</option>
        </select>
      </div>
      {users.filter(u=>(status==='all'||(status==='active')===u.is_active)&&
        [u.full_name,u.phone_e164,u.role].join(' ').toLowerCase().includes(search.toLowerCase().trim())).map((u) => (
        <div className="card" key={u.id}>
          <div className="row between">
            <div>
              <strong>{u.full_name}</strong>{' '}
              <span className={`badge ${u.is_active ? 'badge-green' : 'badge-gray'}`}>{u.role}</span>
              <div className="muted">{formatPhoneDisplay(u.phone_e164)}</div>
            </div>
            <div className="row">
              <button type="button" className="btn btn-primary btn-sm" onClick={() => sendMagicLink(u)}>
                {t('textLoginLink')}
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={()=>{setReset(reset===u.id?'':u.id);setNewPin('');}}>
                {t('resetPin')}
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => toggleActive(u)}>
                {u.is_active ? t('deactivate') : t('reactivate')}
              </button>
            </div>
          </div>
          {reset===u.id&&<form className="field" onSubmit={e=>{e.preventDefault();resetPin(u)}}>
            <label>New six-digit PIN<input type="password" required pattern="[0-9]{6}" maxLength={6} inputMode="numeric" autoComplete="new-password" value={newPin} onChange={e=>setNewPin(e.target.value)}/></label>
            <button disabled={saving} className="btn btn-primary">{t('save')}</button>
          </form>}
        </div>
      ))}
    </div>
  );
};
