import React from 'react';
import { useLang } from '../i18n/LanguageContext';
import { useAuth } from '../contexts/AuthContext';

interface HeaderProps {
  showMenuButton?: boolean;
  onMenuClick?: () => void;
  sectionTitle?: string;
  canPreviewCrew?: boolean;
  previewCrew?: boolean;
  onTogglePreviewCrew?: (next: boolean) => void;
}

export const Header: React.FC<HeaderProps> = ({
  showMenuButton,
  onMenuClick,
  sectionTitle,
  canPreviewCrew,
  previewCrew,
  onTogglePreviewCrew
}) => {
  const { lang, setLang, t } = useLang();
  const { profile } = useAuth();

  return (
    <header className={showMenuButton?"app-header":"app-header guest-header"}>
      <div className="header-left">
        {showMenuButton && (
          <button
            type="button"
            className="menu-btn" aria-haspopup="dialog"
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
        <img className="brand-icon" alt="" width="38" height="38" src="/hp-180.png"/>
        <div className="brand-wrap">
          <div className="brand"><span>{t('appName')}</span><b>HP Crew</b></div>
          {sectionTitle && <div className="brand-sub">{sectionTitle}</div>}
        </div>
      </div>

      <div className="header-controls">
        {canPreviewCrew && onTogglePreviewCrew && (
          <div className="lang-toggle" role="group" aria-label={lang==='es'?'Vista':'View mode'}>
            <button
              type="button"
              className={`lang-btn ${!previewCrew ? 'active' : ''}`}
              aria-pressed={!previewCrew} onClick={() => onTogglePreviewCrew(false)}
            >
              {t('viewAdmin')}
            </button>
            <button
              type="button"
              className={`lang-btn ${previewCrew ? 'active' : ''}`}
              aria-pressed={!!previewCrew} onClick={() => onTogglePreviewCrew(true)}
            >
              {t('viewCrew')}
            </button>
          </div>
        )}
        <div className="lang-toggle" role="group" aria-label={lang==='es'?'Idioma':'Language'}>
          <button
            type="button"
            className={`lang-btn ${lang === 'en' ? 'active' : ''}`}
            aria-pressed={lang==='en'} onClick={() => setLang('en', profile?.id)}
          >
            EN
          </button>
          <button
            type="button"
            className={`lang-btn ${lang === 'es' ? 'active' : ''}`}
            aria-pressed={lang==='es'} onClick={() => setLang('es', profile?.id)}
          >
            ES
          </button>
        </div>
      </div>
    </header>
  );
};
