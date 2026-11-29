import React, { useState, useEffect } from 'react';
import { LanguageProvider, useLang } from './i18n/LanguageContext';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { Header } from './components/Header';
import { Sidebar, AppTab } from './components/Sidebar';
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
  const [activeTab, setActiveTab] = useState<AppTab>('today');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [previewCrew, setPreviewCrew] = useState(false);

  const realIsAdmin = profile?.role === 'approver' || profile?.role === 'office';
  const isAdmin = realIsAdmin && !previewCrew;
  const isApprover = profile?.role === 'approver' && !previewCrew;

  useEffect(() => {
    if (!profile) return;
    setPreviewCrew(false);
    setActiveTab(profile.role === 'employee' ? 'today' : 'overview');
  }, [profile?.id, profile?.role]);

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

  const tabTitles: Record<AppTab, string> = {
    today: t('navToday'),
    emp_schedule: t('navSchedule'),
    hours: t('navMyHours'),
    field: t('navField'),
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

  return (
    <>
      <Header
        showMenuButton
        onMenuClick={() => setDrawerOpen((v) => !v)}
        sectionTitle={tabTitles[activeTab]}
        canPreviewCrew={realIsAdmin}
        previewCrew={previewCrew}
        onTogglePreviewCrew={(next) => {
          setPreviewCrew(next);
          setActiveTab(next ? 'today' : 'overview');
          setDrawerOpen(false);
        }}
      />
      <div className="app-shell">
        <Sidebar
          open={drawerOpen}
          onClose={() => setDrawerOpen(false)}
          activeTab={activeTab}
          onSelect={setActiveTab}
          profile={profile}
          forceCrewView={previewCrew}
        />
        <main className="main-pane">
          <div className="container view-animate" key={`${previewCrew ? 'crew' : 'admin'}-${activeTab}`}>
            {realIsAdmin && previewCrew && (
              <div className="alert alert-ok row between" style={{ marginBottom: 14 }}>
                <span>{t('crewPreviewBanner')}</span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setPreviewCrew(false);
                    setActiveTab('overview');
                  }}
                >
                  {t('backToAdmin')}
                </button>
              </div>
            )}
            {!isAdmin && activeTab === 'today' && <TodayPage />}
            {!isAdmin && activeTab === 'emp_schedule' && <SchedulePage />}
            {!isAdmin && activeTab === 'hours' && <MyHoursPage />}
            {!isAdmin && activeTab === 'field' && <FieldHubPage />}

            {isAdmin && activeTab === 'overview' && <OverviewPage onNavigate={setActiveTab} />}
            {isAdmin && activeTab === 'schedule' && <AdminSchedulePage />}
            {isAdmin && activeTab === 'jobs' && <JobsPage />}
            {isAdmin && activeTab === 'progress' && <JobProgressPage />}
            {isAdmin && activeTab === 'execution' && <OperationsPage />}
            {isAdmin && activeTab === 'scope' && <ScopePurchasingPage />}
            {isAdmin && activeTab === 'subs' && <SubcontractorsPage />}
            {isAdmin && activeTab === 'fleet' && <FleetToolsPage />}
            {isApprover && activeTab === 'expenses' && <AdminExpensesPage />}
            {isApprover && activeTab === 'review' && <TimeReviewPage />}
            {isApprover && activeTab === 'team' && <EmployeesPage />}
            {isApprover && activeTab === 'reports' && <ReportsPage />}
            {isApprover && activeTab === 'margin' && <ProfitabilityPage />}
            {isApprover && activeTab === 'quickbooks' && <QuickBooksPage />}

            {activeTab === 'account' && <AccountPage />}
          </div>
        </main>
      </div>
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
