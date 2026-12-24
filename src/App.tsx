import { Suspense, useEffect, useRef, useState, type ComponentType } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AppLayout, PublicLayout, RequireAuth } from './components/Layout';
import { Spinner } from './components/ui';
import Home from './pages/public/Home';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Assistant } from './components/Assistant';
import { lazyPage } from './lib/lazyPage';
import { pageTitle } from './lib/pageTitle';

const p = <T extends ComponentType<any>>(f: () => Promise<{ default: T }>) => lazyPage(f);
const CvBuilderLanding = p(() => import('./pages/public/CvBuilderLanding'));
const Templates = p(() => import('./pages/public/Templates'));
const HowItWorks = p(() => import('./pages/public/HowItWorks'));
const Pricing = p(() => import('./pages/public/Pricing'));
const Help = p(() => import('./pages/public/Help'));
const Contact = p(() => import('./pages/public/Contact'));
const Legal = p(() => import('./pages/public/Legal'));
const Sources = p(() => import('./pages/public/Sources'));
const SignIn = p(() => import('./pages/public/Auth').then((m) => ({ default: m.SignIn })));
const SignUp = p(() => import('./pages/public/Auth').then((m) => ({ default: m.SignUp })));
const Forgot = p(() => import('./pages/public/Auth').then((m) => ({ default: m.Forgot })));
const Reset = p(() => import('./pages/public/Auth').then((m) => ({ default: m.Reset })));
const NotFound = p(() => import('./pages/public/NotFound'));
const MockCheckout = p(() => import('./pages/public/MockCheckout'));

const Dashboard = p(() => import('./pages/app/Dashboard'));
const Check = p(() => import('./pages/app/Check'));
const Onboarding = p(() => import('./pages/app/Onboarding'));
const Profiles = p(() => import('./pages/app/Profiles'));
const ProfileEditor = p(() => import('./pages/app/ProfileEditor'));
const Opportunities = p(() => import('./pages/app/Opportunities'));
const OpportunityDetail = p(() => import('./pages/app/OpportunityDetail'));
const Saved = p(() => import('./pages/app/Saved'));
const Tracker = p(() => import('./pages/app/Tracker'));
const CvList = p(() => import('./pages/app/CvList'));
const CvEditor = p(() => import('./pages/app/CvEditor'));
const CvPrint = p(() => import('./pages/app/CvPrint'));
const CvImport = p(() => import('./pages/app/CvImport'));
const LetterPrint = p(() => import('./pages/app/LetterPrint'));
const CoverLetter = p(() => import('./pages/app/CoverLetter'));
const Documents = p(() => import('./pages/app/Documents'));
const Notifications = p(() => import('./pages/app/Notifications'));
const Settings = p(() => import('./pages/app/Settings'));
const Billing = p(() => import('./pages/app/Billing'));
const BillingReturn = p(() => import('./pages/app/BillingReturn'));

const AdminLayout = p(() => import('./pages/admin/AdminLayout'));
const AdminOverview = p(() => import('./pages/admin/Overview'));
const AdminUsers = p(() => import('./pages/admin/Users'));
const AdminSources = p(() => import('./pages/admin/Sources'));
const AdminRuns = p(() => import('./pages/admin/Runs'));
const AdminOpportunities = p(() => import('./pages/admin/Opportunities'));
const AdminOpportunityEdit = p(() => import('./pages/admin/OpportunityEdit'));
const AdminPlans = p(() => import('./pages/admin/Plans'));
const AdminPayments = p(() => import('./pages/admin/Payments'));
const AdminAudit = p(() => import('./pages/admin/Audit'));
const AdminConfig = p(() => import('./pages/admin/Config'));

/** After a page change: scroll up, name the tab, and tell screen readers, which hear nothing by themselves. */
function PageChange() {
  const { pathname } = useLocation();
  const first = useRef(true);
  const [said, setSaid] = useState('');
  useEffect(() => {
    window.scrollTo(0, 0);
    document.title = pageTitle(pathname);
    if (first.current) {
      first.current = false; // the browser announces the first page
      return;
    }
    setSaid(document.title);
    // Continue from the top of the new page, unless the page has put the focus somewhere itself.
    // On a slow connection the page is not there yet, so look again until it is.
    let left = 100;
    const t = setInterval(() => {
      const main = document.getElementById('main');
      const ready = main && main.offsetParent !== null;
      if (!ready && --left > 0) return;
      clearInterval(t);
      const at = document.activeElement;
      if (!at || at === document.body || !at.closest('main,[role=dialog]'))
        main?.focus({ preventScroll: true });
    }, 100);
    return () => clearInterval(t);
  }, [pathname]);
  return (
    <p className="sr-only" role="status">
      {said}
    </p>
  );
}

export default function App() {
  return (
    <>
      <PageChange />
      <ErrorBoundary>
        <Suspense fallback={<Spinner className="min-h-[60vh]" />}>
          <Routes>
            <Route element={<PublicLayout />}>
              <Route index element={<Home />} />
              <Route path="cv-builder" element={<CvBuilderLanding />} />
              <Route path="templates" element={<Templates />} />
              <Route path="how-it-works" element={<HowItWorks />} />
              <Route path="pricing" element={<Pricing />} />
              <Route path="help" element={<Help />} />
              <Route path="contact" element={<Contact />} />
              <Route path="privacy" element={<Legal kind="privacy" />} />
              <Route path="terms" element={<Legal kind="terms" />} />
              <Route path="accessibility" element={<Legal kind="accessibility" />} />
              <Route path="sources" element={<Sources />} />
              <Route path="opportunities" element={<Opportunities publicMode />} />
              <Route path="opportunities/:id" element={<OpportunityDetail publicMode />} />
              <Route path="signin" element={<SignIn />} />
              <Route path="login" element={<Navigate to="/signin" replace />} />
              <Route path="signup" element={<SignUp />} />
              <Route path="forgot-password" element={<Forgot />} />
              <Route path="reset-password" element={<Reset />} />
              <Route
                path="mock-checkout/:tracking"
                element={
                  <RequireAuth>
                    <MockCheckout />
                  </RequireAuth>
                }
              />
              <Route path="*" element={<NotFound />} />
            </Route>
            <Route
              path="app/cvs/:id/edit"
              element={
                <RequireAuth>
                  <CvEditor />
                </RequireAuth>
              }
            />
            <Route
              path="app/cvs/:id/print"
              element={
                <RequireAuth>
                  <CvPrint />
                </RequireAuth>
              }
            />
            <Route
              path="app/cover-letters/:id/print"
              element={
                <RequireAuth>
                  <LetterPrint />
                </RequireAuth>
              }
            />
            <Route path="app" element={<AppLayout />}>
              <Route index element={<Dashboard />} />
              <Route path="onboarding" element={<Onboarding />} />
              <Route path="profiles" element={<Profiles />} />
              <Route path="profiles/:type" element={<ProfileEditor />} />
              <Route path="opportunities" element={<Opportunities />} />
              <Route path="opportunities/:id" element={<OpportunityDetail />} />
              <Route path="saved" element={<Saved />} />
              <Route path="tracker" element={<Tracker />} />
              <Route path="check" element={<Check />} />
              <Route path="cvs" element={<CvList />} />
              <Route path="cvs/import" element={<CvImport />} />
              <Route path="cover-letters/:id" element={<CoverLetter />} />
              <Route path="documents" element={<Documents />} />
              <Route path="notifications" element={<Notifications />} />
              <Route path="settings" element={<Settings />} />
              <Route path="billing" element={<Billing />} />
              <Route path="billing/return" element={<BillingReturn />} />
            </Route>
            <Route
              path="admin"
              element={
                <RequireAuth admin>
                  <AdminLayout />
                </RequireAuth>
              }
            >
              <Route index element={<AdminOverview />} />
              <Route path="users" element={<AdminUsers />} />
              <Route path="sources" element={<AdminSources />} />
              <Route path="runs" element={<AdminRuns />} />
              <Route path="opportunities" element={<AdminOpportunities />} />
              <Route path="opportunities/new" element={<AdminOpportunityEdit />} />
              <Route path="opportunities/:id" element={<AdminOpportunityEdit />} />
              <Route path="plans" element={<AdminPlans />} />
              <Route path="payments" element={<AdminPayments />} />
              <Route path="audit" element={<AdminAudit />} />
              <Route path="config" element={<AdminConfig />} />
            </Route>
          </Routes>
        </Suspense>
      </ErrorBoundary>
      {/* The help assistant must never take a page down with it. */}
      <ErrorBoundary fallback={null}>
        <Assistant />
      </ErrorBoundary>
    </>
  );
}
