import React from 'react';
import { useLang } from '../i18n/LanguageContext';
import { Profile } from '../types/database';

export type AppTab =
  | 'today'
  | 'emp_schedule'
  | 'hours'
  | 'field'
  | 'overview'
  | 'schedule'
  | 'jobs'
  | 'progress'
  | 'execution'
  | 'scope'
  | 'subs'
  | 'fleet'
  | 'expenses'
  | 'review'
  | 'team'
  | 'reports'
  | 'margin'
  | 'quickbooks'
  | 'account';

interface SidebarProps {
  open: boolean;
  onClose: () => void;
  activeTab: AppTab;
  onSelect: (tab: AppTab) => void;
  profile: Profile;
  forceCrewView?: boolean;
}

export const Icon: React.FC<{ name: string }> = ({ name }) => {
  const props = {
    className: 'sidebar-icon',
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.85, 'aria-hidden': true,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const
  };
  switch (name) {
    case 'account':
      return <svg {...props}><circle cx="12" cy="12" r="10"/><circle cx="12" cy="9" r="3.2"/><path d="M5.5 19.3c1.8-5.8 11.2-5.8 13 0"/></svg>;
    case 'missing':
      return <svg {...props}><path d="M12 3 2 20h20L12 3Z" strokeLinejoin="round"/><path d="M12 9v5m0 3v.1"/></svg>;
    case 'corrections':
      return <svg {...props}><path d="M15 5 19 9M4 16 17 3q1-1 2 0l2 2q1 1 0 2L8 20l-5 1Z"/></svg>;
    case 'more':
      return <svg {...props}><path d="M4 12h.1M12 12h.1M20 12h.1" strokeWidth="4"/></svg>;
    case 'today':
      return <svg {...props}><path d="M3 10l9-8 9 8v11H3zM9 21v-8h6v8"/></svg>;
    case 'review':
    case 'hours':
      return <svg {...props}><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>;
    case 'overview':
      return <svg {...props}><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/></svg>;
    case 'schedule':
    case 'emp_schedule':
      return <svg {...props}><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>;
    case 'jobs':
      return <svg {...props}><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>;
    case 'progress':
    case 'margin':
      return <svg {...props}><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>;
    case 'execution':
    case 'field':
      return <svg {...props}><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>;
    case 'scope':
    case 'quickbooks':
      return <svg {...props}><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>;
    case 'subs':
      return <svg {...props}><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>;
    case 'fleet':
      return <svg {...props}><rect x="1" y="3" width="15" height="13" rx="1"/><polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/></svg>;
    case 'expenses':
      return <svg {...props}><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>;
    case 'reports':
      return <svg {...props}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>;
    default:
      return <svg {...props}><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>;
  }
};

export const Sidebar: React.FC<SidebarProps> = ({ open, onClose, activeTab, onSelect, profile, forceCrewView }) => {
  const { t } = useLang();
  const isAdmin = !forceCrewView && (profile.role === 'approver' || profile.role === 'office');
  const isApprover = profile.role === 'approver';

  const groups: { label: string; items: { id: AppTab; title: string }[] }[] = isAdmin
    ? [
        {
          label: t('navGroupDailyOps'),
          items: [
            { id: 'overview', title: t('navOverview') },
            { id: 'schedule', title: t('navSchedule') },
            { id: 'jobs', title: t('navJobs') }
          ]
        },
        {
          label: t('navGroupFieldProd'),
          items: [
            { id: 'progress', title: t('navProgress') },
            { id: 'execution', title: t('navExecution') },
            { id: 'scope', title: t('navScopePos') }
          ]
        },
        {
          label: t('navGroupResources'),
          items: [
            { id: 'subs', title: t('navSubs') },
            { id: 'fleet', title: t('navFleetTools') }
          ]
        },
        ...(isApprover
          ? [
              {
                label: t('navGroupPayrollAdmin'),
                items: [
                  { id: 'review' as AppTab, title: t('navTimeReview') },
                  { id: 'expenses' as AppTab, title: t('navExpenses') },
                  { id: 'reports' as AppTab, title: t('navReports') },
                  { id: 'margin' as AppTab, title: t('navMargin') },
                  { id: 'quickbooks' as AppTab, title: t('navQuickBooks') },
                  { id: 'team' as AppTab, title: t('navEmployees') }
                ]
              }
            ]
          : [])
      ]
    : [
        {
          label: t('navGroupMyWork'),
          items: [
            { id: 'today', title: t('navToday') },
            { id: 'emp_schedule', title: t('navSchedule') },
            { id: 'hours', title: t('navMyHours') }
          ]
        },
        {
          label: t('navGroupField'),
          items: [
            { id: 'field', title: t('navField') }
          ]
        }
      ];

  const initials = profile.full_name
    .split(' ')
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const roleLabel = isApprover
    ? t('roleApprover')
    : profile.role === 'office'
    ? t('roleOffice')
    : t('roleEmployee');

  const drawer = React.useRef<HTMLElement>(null);
  React.useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement;
    const panel = drawer.current!;
    const items = [...panel.querySelectorAll('button')];
    items[0]?.focus();
    const resize = () => { if (window.innerWidth>=900) onClose(); };
    const trap = (e: KeyboardEvent) => {
      if (e.key==='Escape') onClose();
      if (e.key!=='Tab') return;
      const first = items[0], last = items[items.length-1];
      if (document.activeElement===(e.shiftKey?first:last)) {
        e.preventDefault();
        (e.shiftKey?last:first).focus();
      }
    };
    window.addEventListener('keydown',trap);
    window.addEventListener('resize',resize);
    return () => {
      window.removeEventListener('keydown',trap);
      window.removeEventListener('resize',resize);
      previous?.focus({preventScroll:true});
    };
  },[open]);

  const pick = (id: AppTab) => {
    onSelect(id);
    onClose();
  };

  return (
    <>
      <div className={`sidebar-backdrop ${open ? 'open' : ''}`} onClick={onClose} aria-hidden="true" />
      <aside ref={drawer} role={open?'dialog':undefined} aria-modal={open||undefined} className={`sidebar ${open ? 'open' : ''}`} aria-label="Navigation">
        <div className="sidebar-top">
          <div className="sidebar-brand">
            <img src="/hp-180.png" width="34" height="34" className="brand-icon" alt="" />
            {t('appName')}
          </div>
          <button type="button" className="sidebar-close" onClick={onClose} aria-label={t('close')}>
            ✕
          </button>
        </div>

        <nav className="sidebar-scroll">
          {groups.map((g) => (
            <div className="nav-group" key={g.label}>
              <div className="nav-group-label">{g.label}</div>
              {g.items.map((item) => (
                <button
                  key={item.id} aria-current={activeTab===item.id?'page':undefined}
                  type="button"
                  className={`sidebar-item ${activeTab === item.id ? 'active' : ''}`}
                  onClick={() => pick(item.id)}
                >
                  <Icon name={item.id} />
                  <span>{item.title}</span>
                </button>
              ))}
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">
          <button
            type="button"
            className={`sidebar-user ${activeTab === 'account' ? 'active' : ''}`}
            onClick={() => pick('account')}
          >
            <div className="avatar">{initials}</div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontWeight: 700, fontSize: 14, color: '#0F172A', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {profile.full_name}
              </div>
              <div className="muted" style={{ fontSize: 12 }}>
                {roleLabel}
              </div>
            </div>
          </button>
        </div>
      </aside>
    </>
  );
};
