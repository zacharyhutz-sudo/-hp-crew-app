import React from 'react';
import { useLang } from '../i18n/LanguageContext';
import { useAuth } from '../contexts/AuthContext';

interface HeaderProps {
  showMenuButton?: boolean;
  onMenuClick?: () => void;
  sectionTitle?: string;
}

export const Header: React.FC<HeaderProps> = ({ showMenuButton, onMenuClick, sectionTitle }) => {
  const { lang, setLang, t } = useLang();
  const { profile } = useAuth();

  return (
    <header className="app-header">
      <div className="header-left">
        {showMenuButton && (
          <button
            type="button"
            className="menu-btn"
            aria-label={t('menu')}
            onClick={onMenuClick}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round">
              <line x1="3" y1="6" x2="21" y2="6" />
              <line x1="3" y1="12" x2="21" y2="12" />
              <line x1="3" y1="18" x2="21" y2="18" />
            </svg>
          </button>
        )}
        <div className="brand-wrap">
          <div className="brand">{t('appName')}</div>
          {sectionTitle && <div className="brand-sub">{sectionTitle}</div>}
        </div>
      </div>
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
