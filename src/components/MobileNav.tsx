import React from 'react';
import { useLang } from '../i18n/LanguageContext';
import { AppTab, Icon } from './Sidebar';

interface Props {
  admin: boolean;
  approver: boolean;
  active: AppTab;
  count: number;
  navigate: (tab: AppTab) => void;
  menu: () => void;
}

export function MobileNav({admin,approver,active,count,navigate,menu}: Props) {
  const {lang,t} = useLang();
  const es = lang==='es';
  const tabs: [AppTab|'more',string][] = admin ? [
    ['overview',es?'Inicio':'Overview'],['schedule',es?'Agenda':'Schedule'],
    approver ? ['review',es?'Horas':'Time'] : ['progress',es?'Avance':'Progress'],
    ['jobs',es?'Obras':'Jobs'],['more',es?'Más':'More']
  ] : [
    ['today',t('navToday')],['emp_schedule',es?'Agenda':'Schedule'],
    ['hours',es?'Horas':'Hours'],['field',es?'Campo':'Field'],['account',es?'Cuenta':'Account']
  ];
  const selected=tabs.findIndex(([key])=>key===active);
  return <nav className="mobile-nav" style={{'--tab-index':selected<0?4:selected} as React.CSSProperties} aria-label={es?'Principal':'Primary'}>
    {tabs.map(([key,label])=>{
      const current = key===active || (key==='more' && !tabs.some(([k])=>k===active));
      return <button key={key} type="button" aria-current={current?'page':undefined}
        aria-haspopup={key==='more'?'dialog':undefined}
        onClick={()=>key==='more'?menu():navigate(key)}>
        <Icon name={key}/>{label}
        {key==='review' && count>0 && <span className="nav-count">{count>99?'99+':count}</span>}
      </button>;
    })}
  </nav>;
}
