import React, { useState } from 'react';
import { LanguageProvider, useLang } from './i18n/LanguageContext';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { Header } from './components/Header';
import { LoginPage } from './pages/LoginPage';
import { AccountPage } from './pages/AccountPage';
import { TodayPage } from './pages/employee/TodayPage';
import { SchedulePage } from './pages/employee/SchedulePage';
import { MyHoursPage } from './pages/employee/MyHoursPage';
import { OverviewPage } from './pages/admin/OverviewPage';
import { JobsPage } from './pages/admin/JobsPage';
import { AdminSchedulePage } from './pages/admin/AdminSchedulePage';
import { TimeReviewPage } from './pages/admin/TimeReviewPage';
import { EmployeesPage } from './pages/admin/EmployeesPage';
import { ReportsPage } from './pages/admin/ReportsPage';

const AppShell: React.FC = () => {
  const { profile, loading } = useAuth();
  const { t } = useLang();
  const [empTab, setEmpTab] = useState<'today' | 'schedule' | 'hours' | 'account'>('today');
  const [adminTab, setAdminTab] = useState<'overview' | 'schedule' | 'review' | 'jobs' | 'team' | 'reports' | 'account'>('overview');

  if (loading) {
    return (
      <>
        <Header />
        <div className="container"><div className="card">{t('loading')}</div></div>
      </>
    );
  }

  if (!profile) {
    return (
      <>
        <Header />
        <LoginPage />
      </>
    );
  }

  const isAdmin = profile.role === 'approver' || profile.role === 'office';
  const isApprover = profile.role === 'approver';

  if (isAdmin) {
    return (
      <>
        <Header />
        <div className="container">
          <div className="admin-tabs">
            <button type="button" className={`btn btn-sm ${adminTab === 'overview' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setAdminTab('overview')}>{t('navOverview')}</button>
            <button type="button" className={`btn btn-sm ${adminTab === 'schedule' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setAdminTab('schedule')}>{t('navSchedule')}</button>
            <button type="button" className={`btn btn-sm ${adminTab === 'jobs' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setAdminTab('jobs')}>{t('navJobs')}</button>
            {isApprover && (
              <>
                <button type="button" className={`btn btn-sm ${adminTab === 'review' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setAdminTab('review')}>{t('navTimeReview')}</button>
                <button type="button" className={`btn btn-sm ${adminTab === 'team' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setAdminTab('team')}>{t('navEmployees')}</button>
                <button type="button" className={`btn btn-sm ${adminTab === 'reports' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setAdminTab('reports')}>{t('navReports')}</button>
              </>
            )}
            <button type="button" className={`btn btn-sm ${adminTab === 'account' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setAdminTab('account')}>{t('navAccount')}</button>
          </div>

          {adminTab === 'overview' && <OverviewPage />}
          {adminTab === 'schedule' && <AdminSchedulePage />}
          {adminTab === 'jobs' && <JobsPage />}
          {adminTab === 'review' && isApprover && <TimeReviewPage />}
          {adminTab === 'team' && isApprover && <EmployeesPage />}
          {adminTab === 'reports' && isApprover && <ReportsPage />}
          {adminTab === 'account' && <AccountPage />}
        </div>
      </>
    );
  }

  return (
    <>
      <Header />
      <div className="container">
        {empTab === 'today' && <TodayPage />}
        {empTab === 'schedule' && <SchedulePage />}
        {empTab === 'hours' && <MyHoursPage />}
        {empTab === 'account' && <AccountPage />}
      </div>
      <nav className="bottom-nav">
        <button type="button" className={`nav-item ${empTab === 'today' ? 'active' : ''}`} onClick={() => setEmpTab('today')}>{t('navToday')}</button>
        <button type="button" className={`nav-item ${empTab === 'schedule' ? 'active' : ''}`} onClick={() => setEmpTab('schedule')}>{t('navSchedule')}</button>
        <button type="button" className={`nav-item ${empTab === 'hours' ? 'active' : ''}`} onClick={() => setEmpTab('hours')}>{t('navMyHours')}</button>
        <button type="button" className={`nav-item ${empTab === 'account' ? 'active' : ''}`} onClick={() => setEmpTab('account')}>{t('navAccount')}</button>
      </nav>
    </>
  );
};

export const App: React.FC = () => (
  <LanguageProvider>
    <AuthProvider>
      <AppShell />
    </AuthProvider>
  </LanguageProvider>
);

export default App;
