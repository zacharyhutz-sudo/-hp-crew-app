import React, { useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { useLang } from '../../i18n/LanguageContext';
import { todayNY, shiftDate, getPayWeekRange } from '../../lib/dates';

export const ReportsPage: React.FC = () => {
  const { session } = useAuth();
  const { lang, t } = useLang();
  const defaultRange = getPayWeekRange(todayNY());
  const [startDate, setStartDate] = useState(defaultRange.start);
  const [endDate, setEndDate] = useState(defaultRange.end);
  const [includePending, setIncludePending] = useState(false);
  const [reportLang, setReportLang] = useState<'en' | 'es'>(lang);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const download = async (format: 'xlsx' | 'csv') => {
    setBusy(true);
    setErr(null);
    try {
      const params = new URLSearchParams({
        start: startDate,
        end: endDate,
        format,
        includePending: String(includePending),
        lang: reportLang
      });
      const res = await fetch(`/api/export-payroll?${params.toString()}`, {
        headers: { Authorization: `Bearer ${session?.access_token}` }
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || 'Export failed');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `HP_Payroll_${startDate}_to_${endDate}.${format}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card">
      <h2>{t('reportsTitle')}</h2>
      <div className="row" style={{marginBottom:14}}>
        {[0,-7].map(offset=><button key={offset} className="btn btn-secondary" onClick={()=>{
          setStartDate(shiftDate(defaultRange.start,offset));setEndDate(shiftDate(defaultRange.end,offset));
        }}>{offset?t('prevWeek'):lang==='es'?'Esta semana':'This week'}</button>)}
      </div>
      {err && <div className="alert alert-error">{err}</div>}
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
      <div className="field">
        <label>{t('reportLanguage')}</label>
        <select value={reportLang} onChange={(e) => setReportLang(e.target.value as 'en' | 'es')}>
          <option value="en">English</option>
          <option value="es">Español</option>
        </select>
      </div>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
        <input type="checkbox" checked={includePending} onChange={(e) => setIncludePending(e.target.checked)} style={{ width: 20, height: 20 }} />
        {t('includePending')}
      </label>
      <div className="action-row">
        <button type="button" className="btn btn-primary" disabled={busy||!startDate||!endDate||startDate>endDate} onClick={() => download('xlsx')}>
          {t('exportExcel')}
        </button>
        <button type="button" className="btn btn-secondary" disabled={busy||!startDate||!endDate||startDate>endDate} onClick={() => download('csv')}>
          {t('exportCsv')}
        </button>
      </div>
    </div>
  );
};
