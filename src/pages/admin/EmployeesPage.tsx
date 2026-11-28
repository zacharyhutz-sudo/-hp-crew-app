import React, { useEffect, useState, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useLang } from '../../i18n/LanguageContext';
import { Profile, UserRole } from '../../types/database';
import { formatPhoneDisplay } from '../../lib/phoneAuth';

export const EmployeesPage: React.FC = () => {
  const { session } = useAuth();
  const { t } = useLang();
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
    const nextPin = window.prompt(`New 6-digit PIN for ${u.full_name}:`);
    if (!nextPin || nextPin.trim().length < 6) return;
    try {
      await callAdminApi('admin-users', { action: 'reset_pin', userId: u.id, pin: nextPin.trim() });
      setMsg(`PIN updated for ${u.full_name}.`);
    } catch (err: any) {
      setMsg(err.message);
    }
  };

  const toggleActive = async (u: Profile) => {
    try {
      await callAdminApi('admin-users', { action: 'toggle_active', userId: u.id, isActive: !u.is_active });
      await load();
    } catch (err: any) {
      setMsg(err.message);
    }
  };

  return (
    <div>
      <div className="card">
        <h3>{t('addEmployee')}</h3>
        {msg && <div className="alert alert-ok">{msg}</div>}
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
              <input value={pin} onChange={(e) => setPin(e.target.value)} placeholder="6+ digits" required />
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
      </div>

      {users.map((u) => (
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
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => resetPin(u)}>
                {t('resetPin')}
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => toggleActive(u)}>
                {u.is_active ? t('deactivate') : t('reactivate')}
              </button>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
};
