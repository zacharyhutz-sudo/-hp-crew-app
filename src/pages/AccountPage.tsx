import { EllaIntegration } from './EllaIntegration';
import React from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useLang } from '../i18n/LanguageContext';
import { formatPhoneDisplay } from '../lib/phoneAuth';

export const AccountPage: React.FC = () => {
  const { profile, signOut } = useAuth();
  const { lang, setLang, t } = useLang();

  if (!profile) return null;

  const roleLabel =
    profile.role === 'approver'
      ? t('roleApprover')
      : profile.role === 'office'
      ? t('roleOffice')
      : t('roleEmployee');

  return (
    <div className="card">
      <h2>{t('accountTitle')}</h2>
      <p><strong>{profile.full_name}</strong></p>
      <p className="muted">{formatPhoneDisplay(profile.phone_e164)} · {roleLabel}</p>

      <div className="field" style={{ marginTop: 16 }}>
        <label>{t('languagePreference')}</label>
        <div className="row">
          <button
            type="button"
            className={`btn btn-sm ${lang === 'en' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setLang('en', profile.id)}
          >
            English
          </button>
          <button
            type="button"
            className={`btn btn-sm ${lang === 'es' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setLang('es', profile.id)}
          >
            Español
          </button>
        </div>
      </div>

      {profile.role === 'approver' && <EllaIntegration />}

      <p className="muted" style={{ marginTop: 16 }}>{t('helpContact')}</p>

      <button type="button" className="btn btn-secondary btn-block" style={{ marginTop: 16 }} onClick={signOut}>
        {t('signOut')}
      </button>
    </div>
  );
};
