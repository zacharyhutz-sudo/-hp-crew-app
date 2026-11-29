import React, { useState } from 'react';
import { LanguageProvider, useLang } from './i18n/LanguageContext';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { Header } from './components/Header';
import { Sidebar, AdminTab } from './components/Sidebar';
import { LoginPage } from './pages/LoginPage';
import { AccountPage } from './pages/AccountPage';
import { TodayPage } from './pages/employee/TodayPage';
import { SchedulePage } from './pages/employee/SchedulePage';
import { MyHoursPage } from './pages/employee/MyHoursPage';
import { FieldHubPage } from './pages/employee/FieldHubPage';
import { OverviewPage } from './pages/admin/OverviewPage';
import { JobsPage } from './pages/admin/JobsPage';
import { AdminSchedulePage } from './pages/admin/AdminSchedulePage';
import { TimeReviewPage } from './pages/admin/TimeReviewPage';
import { EmployeesPage } from './pages/admin/EmployeesPage';
import { ReportsPage } from './pages/admin/ReportsPage';
import { SubcontractorsPage } from './pages/admin/SubcontractorsPage';
import { JobProgressPage } from './pages/admin/JobProgressPage';
import { AdminExpensesPage } from './pages/admin/AdminExpensesPage';
import { OperationsPage } from './pages/admin/OperationsPage';
import { ScopePurchasingPage } from './pages/admin/ScopePurchasingPage';
import { FleetToolsPage } from './pages/admin/FleetToolsPage';
import { QuickBooksPage } from './pages/admin/QuickBooksPage';
import { ProfitabilityPage } from './pages/admin/ProfitabilityPage';

const AppShell: React.FC = () => {
  const { profile, loading } = useAuth();
  const { t } = useLang();
  const [empTab, setEmpTab] = useState<'today' | 'schedule' | 'hours' | 'field' | 'account'>('today');
  const [adminTab, setAdminTab] = useState<AdminTab>('overview');
  const [drawerOpen, setDrawerOpen] = useState(false);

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

  const tabTitles: Record<AdminTab, string> = {
    overview: t('navOverview'),
    schedule: t('navSchedule'),
    jobs: t('navJobs'),
    progress: t('navProgress'),
    execution: t('navExecution'),
    scope: t('navScopePos'),
    subs: t('navSubs'),
    fleet: t('navFleetTools'),
    expenses: t('navExpenses'),
    review: t('navTimeReview'),
    team: t('navEmployees'),
    reports: t('navReports'),
    margin: t('navMargin'),
    quickbooks: t('navQuickBooks'),
    account: t('navAccount')
  };

  if (isAdmin) {
    return (
      <>
        <Header
          showMenuButton
          onMenuClick={() => setDrawerOpen((v) => !v)}
          sectionTitle={tabTitles[adminTab]}
        />
        <div className="app-shell">
          <Sidebar
            open={drawerOpen}
            onClose={() => setDrawerOpen(false)}
            activeTab={adminTab}
            onSelect={setAdminTab}
            profile={profile}
          />
          <main className="main-pane">
            <div className="container view-animate" key={adminTab}>
              {adminTab === 'overview' && <OverviewPage />}
              {adminTab === 'schedule' && <AdminSchedulePage />}
              {adminTab === 'jobs' && <JobsPage />}
              {adminTab === 'progress' && <JobProgressPage />}
              {adminTab === 'execution' && <OperationsPage />}
              {adminTab === 'scope' && <ScopePurchasingPage />}
              {adminTab === 'subs' && <SubcontractorsPage />}
              {adminTab === 'fleet' && <FleetToolsPage />}
              {adminTab === 'expenses' && isApprover && <AdminExpensesPage />}
              {adminTab === 'review' && isApprover && <TimeReviewPage />}
              {adminTab === 'team' && isApprover && <EmployeesPage />}
              {adminTab === 'reports' && isApprover && <ReportsPage />}
              {adminTab === 'margin' && isApprover && <ProfitabilityPage />}
              {adminTab === 'quickbooks' && isApprover && <QuickBooksPage />}
              {adminTab === 'account' && <AccountPage />}
            </div>
          </main>
        </div>
      </>
    );
  }

  return (
    <>
      <Header />
      <div className="container view-animate" key={empTab}>
        {empTab === 'today' && <TodayPage />}
        {empTab === 'schedule' && <SchedulePage />}
        {empTab === 'hours' && <MyHoursPage />}
        {empTab === 'field' && <FieldHubPage />}
        {empTab === 'account' && <AccountPage />}
      </div>
      <nav className="bottom-nav">
        <button type="button" className={`nav-item ${empTab === 'today' ? 'active' : ''}`} onClick={() => setEmpTab('today')}>{t('navToday')}</button>
        <button type="button" className={`nav-item ${empTab === 'schedule' ? 'active' : ''}`} onClick={() => setEmpTab('schedule')}>{t('navSchedule')}</button>
        <button type="button" className={`nav-item ${empTab === 'hours' ? 'active' : ''}`} onClick={() => setEmpTab('hours')}>{t('navMyHours')}</button>
        <button type="button" className={`nav-item ${empTab === 'field' ? 'active' : ''}`} onClick={() => setEmpTab('field')}>{t('navField')}</button>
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
