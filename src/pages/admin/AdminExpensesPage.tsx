import React, { useEffect, useState, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useLang } from '../../i18n/LanguageContext';
import { Expense } from '../../types/database';
import { getSignedOpsUrl } from '../../lib/storage';

export const AdminExpensesPage: React.FC = () => {
  const { profile } = useAuth();
  const { t } = useLang();
  const [items, setItems] = useState<Expense[]>([]);

  const load = useCallback(async () => {
    const { data } = await supabase
      .from('expenses')
      .select('*, jobs(id, job_number, title), profiles!submitted_by(id, full_name)')
      .order('expense_date', { ascending: false })
      .limit(100);
    setItems((data as Expense[]) || []);
  }, []);

  useEffect(() => { load(); }, [load]);

  const setStatus = async (id: string, status: 'approved' | 'rejected') => {
    await supabase
      .from('expenses')
      .update({ status, approved_by: profile?.id || null, approved_at: new Date().toISOString() })
      .eq('id', id);
    await load();
  };

  const openReceipt = async (path: string | null) => {
    const url = await getSignedOpsUrl(path);
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="card">
      <h2>{t('navExpenses')}</h2>
      {items.map((ex) => (
        <div key={ex.id} style={{ padding: '12px 0', borderTop: '1px solid #E2E8F0' }}>
          <div className="row between">
            <div>
              <strong>{ex.vendor} — ${(ex.amount_cents / 100).toFixed(2)}</strong>{' '}
              {ex.is_reimbursement && <span className="badge badge-warn">Reimbursement</span>}
              <div className="muted">
                {ex.expense_date} · {ex.profiles?.full_name} · #{ex.jobs?.job_number} {ex.jobs?.title} ({ex.category})
              </div>
            </div>
            <span className={`badge ${ex.status === 'approved' ? 'badge-green' : ex.status === 'rejected' ? 'badge-red' : 'badge-warn'}`}>
              {ex.status}
            </span>
          </div>
          <div className="row" style={{ marginTop: 8 }}>
            {ex.receipt_path && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => openReceipt(ex.receipt_path)}>
                {t('viewFile')}
              </button>
            )}
            {ex.status !== 'approved' && (
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setStatus(ex.id, 'approved')}>
                {t('approve')}
              </button>
            )}
            {ex.status !== 'rejected' && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setStatus(ex.id, 'rejected')}>
                {t('reject')}
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
};
