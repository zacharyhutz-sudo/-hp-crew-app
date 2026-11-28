import React from 'react';
import { useLang } from '../i18n/LanguageContext';
import { useAuth } from '../contexts/AuthContext';

export const Header: React.FC = () => {
  const { lang, setLang, t } = useLang();
  const { profile } = useAuth();

  return (
    <header className="app-header">
      <div className="brand">{t('appName')}</div>
      <div className="lang-toggle" role="group" aria-label="Language">
        <button
          type="button"
          className={`lang-btn ${lang === 'en' ? 'active' : ''}`}
          onClick={() => setLang('en', profile?.id)}
        >
          EN
        </button>
        <button
          type="button"
          className={`lang-btn ${lang === 'es' ? 'active' : ''}`}
          onClick={() => setLang('es', profile?.id)}
        >
          ES
        </button>
      </div>
    </header>
  );
};
