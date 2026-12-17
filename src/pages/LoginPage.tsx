import React, { useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useLang } from '../i18n/LanguageContext';

export const LoginPage: React.FC = () => {
  const { signInWithPhonePin } = useAuth();
  const { t } = useLang();
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorKey(null);
    setBusy(true);
    const err = await signInWithPhonePin(phone, pin);
    setBusy(false);
    if (err) setErrorKey(err);
  };

  return (
    <div className="container sign-in">
      <img src="/hp-180.png" alt="" width="78" height="78" />
      <div className="card">
        <h2>{t('signIn')}</h2>
        {errorKey && (
          <div className="alert alert-error">{t(errorKey as any)}</div>
        )}
        <form onSubmit={handleSubmit}>
          <div className="field">
            <label htmlFor="phone">{t('phoneLabel')}</label>
            <input
              id="phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder={t('phonePlaceholder')}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="pin">{t('pinLabel')}</label>
            <input
              id="pin"
              type="password"
              inputMode="numeric"
              autoComplete="current-password"
              placeholder={t('pinPlaceholder')}
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              required
            />
          </div>
          <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
            {busy ? t('loading') : t('signIn')}
          </button>
        </form>
        <p className="muted" style={{ marginTop: 16 }}>{t('signInHelp')}</p>
      </div>
    </div>
  );
};
