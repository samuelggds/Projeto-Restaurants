import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  Outlet,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';

const Login = lazy(() => import('../pages/Login/Login'));
const AdminPortalEntry = lazy(() => import('../pages/Login/AdminPortalEntry'));
const AdminPortalLoginGate = lazy(() => import('../pages/Login/AdminPortalLoginGate'));
const RecoverPassword = lazy(() => import('../pages/RecoverPassword/RecoverPassword'));
const ChangePasswordPage = lazy(() => import('../pages/ChangePassword/ChangePasswordPage'));
const AdminDashboard = lazy(() => import('../pages/admin/Admin'));
const AdminProfile = lazy(() => import('../pages/admin/AdminProfile/AdminProfile'));
const AdminAiLayer = lazy(() => import('../pages/admin/components/AdminAiLayer'));
const Register = lazy(() => import('../pages/Register/Register'));
const UserProfile = lazy(() => import('../pages/Profile/Profile'));
const CourierDashboard = lazy(() => import('../pages/Courier/CourierWorkspace'));
const DeliveryTrackingPage = lazy(() => import('../pages/tracking/DeliveryTrackingPage'));
const DeliveredOrderPage = lazy(() => import('../pages/tracking/DeliveredOrderPage'));
const DeliveryChatPage = lazy(() => import('../pages/tracking/DeliveryChatPage'));
const GuestOrdersPage = lazy(() => import('../pages/orders/GuestOrdersPage'));
const OrderPixPaymentPage = lazy(() => import('../pages/payment/OrderPixPaymentPage'));
const DeliveryCustomerAlertLayer = lazy(
  () => import('../pages/tracking/DeliveryCustomerAlertLayer'),
);
const SuperAdminPage = lazy(() => import('../pages/super_admin/SuperAdminPage'));
const SystemBlockedPage = lazy(() => import('../pages/SystemBlocked/SystemBlocked'));
const Home = lazy(() => import('../pages/Home/Home'));
const DigitalMenu = lazy(() => import('../pages/digital-menu/DigitalMenuIdentityEntryPage'));
const KitchenPage = lazy(() => import('../pages/kitchen/KitchenPage'));
const WaiterPage = lazy(() => import('../pages/waiter/WaiterPage'));
const AttendantPage = lazy(() => import('../pages/attendant/AttendantPage'));
const NfcIntakePage = lazy(() => import('../pages/shared/NfcIntakePage'));
const NfcCustomerReadOnlyPage = lazy(() => import('../pages/shared/NfcCustomerReadOnlyPage'))
const EmployeeOnboardingBoundary = lazy(
  () => import('../components/EmployeeOnboarding/EmployeeOnboardingBoundary'),
);
const GastroNexaLanding = lazy(() => import('../pages/Marketing/GastroNexaLanding'));
const RestaurantTrialSignup = lazy(() => import('../pages/Marketing/onboarding/RestaurantTrialSignup'));
import { RESTAURANT_TRIAL_PATH } from '../pages/Marketing/marketingPaths';
const RestaurantLandingPage = lazy(
  () => import('../pages/restaurant-landing/RestaurantLandingPage'),
);
import api from '../Services/api';
import tablesService from '../Services/tablesService';
import restaurantSettingsService from '../Services/restaurantSettingsService';
import { useAuth } from '../contexts/authContext';
import { getAccessToken } from '../modules/auth/session/authSession';
import {
  clearSystemBlockState,
  findBlockingInvoice,
  getSystemBlockState,
  setSystemBlockState,
  subscribeSystemBlockState,
} from '../Services/systemBlock';
import {
  authorizeRoute,
  shouldEndSuperAdminSession,
  TENANT_LOGIN_REDIRECT,
} from './routeAuthorization';
import SystemAvailabilityGate from './SystemAvailabilityGate';
import LegacyRestaurantLink from './LegacyRestaurantLink';
import SystemMaintenancePage from '../pages/SystemMaintenance/SystemMaintenance';
import BrowserTabBranding from '../components/BrowserTabBranding/BrowserTabBranding';
import AppLoadingScreen from '../components/AppLoadingScreen/AppLoadingScreen';
import {
  buildAuthEntryUrl,
  buildSessionEntryUrl,
  getCurrentReturnPath,
  getSafeNextPath,
  rememberTenantSlug,
  TENANT_REQUIRED_PATH,
} from '../shared/navigation/authNavigation';
import { consumeSignedOutEntryUrl } from '../shared/navigation/sessionEntry';
import { CustomDomainTenantProvider } from '../shared/tenant/CustomDomainTenantProvider';
import { useCustomDomainTenant } from '../shared/tenant/useCustomDomainTenant';
import { isNfcStaffReturnPath } from '../pages/shared/nfcEntryNavigation';

function getCustomerReturnPath(location: ReturnType<typeof useLocation>) {
  const isAuthEntry = /^\/[^/]+\/(?:login|register|recover-password)$/u.test(location.pathname);

  if (isAuthEntry) {
    const requestedNext = getSafeNextPath(new URLSearchParams(location.search).get('next'));
    if (requestedNext) return requestedNext;

    const restaurantAuth = location.pathname.match(
      /^\/([^/]+)\/(?:login|register|recover-password)$/u,
    );
    return restaurantAuth ? getSafeNextPath(`/${restaurantAuth[1]}`) : '';
  }

  return getSafeNextPath(getCurrentReturnPath(location));
}

function RouteLoading() {
  return <AppLoadingScreen />;
}

function SuperAdminSessionBoundary({ children }: { children: ReactNode }) {
  const { user, logout, isLoading } = useAuth();
  const location = useLocation();
  const logoutInProgress = useRef(false);

  useEffect(() => {
    if (isLoading || logoutInProgress.current) return;
    if (!shouldEndSuperAdminSession(location.pathname, user)) return;

    logoutInProgress.current = true;
    logout();
  }, [isLoading, location.pathname, logout, user]);

  useEffect(() => {
    if (String(user?.role || '').toUpperCase() !== 'SUPER_ADMIN') {
      logoutInProgress.current = false;
    }
  }, [user]);

  if (!isLoading && shouldEndSuperAdminSession(location.pathname, user)) return <RouteLoading />;
  return <>{children}</>;
}

function RootPublicEntry({ signup = false }: { signup?: boolean }) {
  const custom = useCustomDomainTenant();
  if (custom.loading) return <RouteLoading />;
  if (custom.isCustomDomain) {
    if (signup) return <Navigate to="/" replace />;
    return custom.tenant?.surface === 'LANDING' ? <RestaurantLandingPage /> : <Home />;
  }
  if (custom.error) return <TenantRequiredPage />;
  return signup ? <RestaurantTrialSignup /> : <GastroNexaLanding />;
}

function CustomDomainMenuRedirect() {
  const custom = useCustomDomainTenant();
  const location = useLocation();

  useEffect(() => {
    const menuHost = String(custom.tenant?.menuHost || '').trim().toLowerCase();
    if (!menuHost) return;
    const destination = new URL(`https://${menuHost}`);
    destination.pathname = location.pathname;
    destination.search = location.search;
    destination.hash = location.hash;
    window.location.replace(destination.toString());
  }, [custom.tenant?.menuHost, location.hash, location.pathname, location.search]);

  return <RouteLoading />;
}

function CustomDomainRoute({
  children,
  fallback,
}: {
  children: ReactNode;
  fallback: ReactNode;
}) {
  const custom = useCustomDomainTenant();
  if (custom.loading) return <RouteLoading />;
  if (custom.isCustomDomain) {
    if (custom.tenant?.surface === 'LANDING') return <CustomDomainMenuRedirect />;
    return <>{children}</>;
  }
  if (custom.error) return <TenantRequiredPage />;
  return <>{fallback}</>;
}

function TenantRequiredPage() {
  return (
    <main className="app-route-loading" aria-live="polite">
      <div>
        <h1>Restaurante não informado</h1>
        <p>Use o link do seu restaurante, por exemplo: /north-pizza.</p>
      </div>
    </main>
  );
}

function LegacyLoginRedirect() {
  const location = useLocation();
  return <Navigate to={consumeSignedOutEntryUrl(location)} replace />;
}


type LegalPage = 'termos' | 'privacidade' | 'cookies';

function StaticLegalPageRedirect({ page }: { page: LegalPage }) {
  useEffect(() => {
    window.location.replace(`/${page}/index.html`);
  }, [page]);

  return <RouteLoading />;
}

function TenantLegalPageRedirect({ page }: { page: LegalPage }) {
  const { restaurantSlug } = useParams();
  const navigate = useNavigate();
  const normalizedSlug = String(restaurantSlug || '').trim().toLowerCase();

  useEffect(() => {
    let active = true;

    if (!normalizedSlug) {
      navigate(TENANT_REQUIRED_PATH, { replace: true });
      return () => {
        active = false;
      };
    }

    void restaurantSettingsService
      .getPublicSettingsBySlug(normalizedSlug)
      .then((settings) => {
        if (!active) return;
        const restaurantId = Number(settings?.restaurantId || settings?.restaurant?.id || 0);
        if (!Number.isInteger(restaurantId) || restaurantId <= 0) {
          navigate(TENANT_REQUIRED_PATH, { replace: true });
          return;
        }
        rememberTenantSlug(normalizedSlug);
        window.location.replace(`/${page}/index.html`);
      })
      .catch(() => {
        if (active) navigate(TENANT_REQUIRED_PATH, { replace: true });
      });

    return () => {
      active = false;
    };
  }, [navigate, normalizedSlug, page]);

  return <RouteLoading />;
}

function LegacyTableQrRedirect() {
  const navigate = useNavigate();
  const { tableNumber } = useParams();
  const [searchParams] = useSearchParams();
  const [failed, setFailed] = useState(false);
  const search = searchParams.toString();

  useEffect(() => {
    let active = true;
    const currentParams = new URLSearchParams(search);
    const restaurantId = currentParams.get('rid') || currentParams.get('restaurantId') || '';
    const tableToken = currentParams.get('tk') || currentParams.get('token') || '';

    tablesService
      .resolvePublicTable({
        tableNumber,
        tableToken,
        restaurantId,
      })
      .then((table) => {
        if (!active) return;

        const slug = String(table?.restaurantSlug || '')
          .trim()
          .toLowerCase();
        const number = Number(table?.number || tableNumber);

        if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(slug) || !Number.isInteger(number) || number <= 0) {
          setFailed(true);
          return;
        }

        currentParams.set('rid', String(table.restaurantId || restaurantId));
        currentParams.set('tk', String(tableToken));
        currentParams.delete('restaurantId');
        currentParams.delete('token');

        navigate(`/${slug}/mesa/${number}?${currentParams.toString()}`, { replace: true });
      })
      .catch(() => {
        if (active) setFailed(true);
      });

    return () => {
      active = false;
    };
  }, [navigate, search, tableNumber]);

  if (failed) return <Navigate to={TENANT_REQUIRED_PATH} replace />;
  return <RouteLoading />;
}

function RestaurantMenuGate() {
  const { restaurantSlug } = useParams();
  const normalizedSlug = String(restaurantSlug || '')
    .trim()
    .toLowerCase();

  useEffect(() => {
    if (normalizedSlug) rememberTenantSlug(normalizedSlug);
  }, [normalizedSlug]);

  if (!normalizedSlug) return <Navigate to={TENANT_REQUIRED_PATH} replace />;
  return <Home />;
}

export function RequireAuth() {
  const { user, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) return <RouteLoading />;
  if (!user) return <Navigate to={buildSessionEntryUrl(location)} replace />;
  return <Outlet />;
}

function PageTransition() {
  return (
    <div className="app-page-transition" style={{ animation: 'none' }}>
      <Outlet />
    </div>
  );
}

export function RouteAuthorizationGuard() {
  const { user, isLoading } = useAuth();
  const customDomain = useCustomDomainTenant();
  const location = useLocation();

  if (customDomain.loading) return <RouteLoading />;

  if (isLoading) {
    const publicDecision = authorizeRoute(location.pathname, null, {
      customDomain: customDomain.isCustomDomain,
    });
    return 'redirectTo' in publicDecision ? <RouteLoading /> : <Outlet />;
  }

  // Keep the restaurant's TEAM login mounted through the auth state update.
  // Otherwise the guard redirects to /waiter before Login can honor ?next=.
  const teamSlug = /^\/([a-z0-9][a-z0-9_-]{0,99})\/team\/?$/u.exec(location.pathname)?.[1];
  const teamNext = new URLSearchParams(location.search).get('next') || '';
  const nextTenant = /^\/([a-z0-9][a-z0-9_-]{0,99})\/nfc\//u.exec(teamNext)?.[1];
  const role = String(user?.role || '').toUpperCase();
  const subRole = String(user?.subRole || '').toUpperCase();
  if (user?.mustChangePassword !== true && teamSlug && nextTenant === teamSlug && isNfcStaffReturnPath(teamNext) &&
      (role === 'ADMIN' || (role === 'FUNCIONARIO' && ['GARCOM', 'ATENDENTE'].includes(subRole)))) {
    return <Outlet />;
  }

  const decision = authorizeRoute(location.pathname, user, {
    customDomain: customDomain.isCustomDomain,
  });
  if ('redirectTo' in decision) {
    const isCustomer = String(user?.role || '').toUpperCase() === 'CLIENTE';
    const customerReturnPath = isCustomer ? getCustomerReturnPath(location) : '';
    let redirectTo = decision.redirectTo;

    if (isCustomer && decision.redirectTo === '/change-password') {
      const params = new URLSearchParams();
      if (customerReturnPath) params.set('next', customerReturnPath);
      redirectTo = buildAuthEntryUrl('/change-password', params);
    } else if (isCustomer && customerReturnPath) {
      redirectTo = customerReturnPath;
    } else if (decision.redirectTo === TENANT_LOGIN_REDIRECT) {
      redirectTo = user ? TENANT_REQUIRED_PATH : buildSessionEntryUrl(location);
    }

    return <Navigate to={redirectTo} replace />;
  }
  return <Outlet />;
}

function BillingGate() {
  const { user, isLoading } = useAuth();
  const [blockState, setBlockState] = useState(() => getSystemBlockState());
  const [isCheckingBilling, setIsCheckingBilling] = useState(true);
  const role = String(user?.role || '').toUpperCase();
  const restaurantId = Number(user?.restaurantId || user?.restaurant?.id || 0);

  useEffect(() => subscribeSystemBlockState(() => setBlockState(getSystemBlockState())), []);

  useEffect(() => {
    let active = true;
    let checking = false;
    let requestSequence = 0;

    const validateBillingBlock = async () => {
      if (isLoading || checking) return;
      checking = true;
      const sequence = ++requestSequence;
      try {
        const token = getAccessToken();
        if (!token || role === 'SUPER_ADMIN') {
          clearSystemBlockState();
          return;
        }
        if (!Number.isInteger(restaurantId) || restaurantId <= 0) {
          // Never infer a tenant from a different account's persisted block state.
          return;
        }
        // The backend validates billing for every protected employee/customer
        // operation. Do not poll from their screens: no client billing state
        // or extra tenant requests are needed to operate safely.
        if (role !== 'ADMIN') {
          // Staff only rechecks when a known prior block exists; normal
          // operational screens never emit an extra availability request.
          const existing = getSystemBlockState();
          if (!existing || existing.restaurantId !== restaurantId) return;
          const availability = await api.get<{ restaurantId?: number; available?: boolean }>(
            `/restaurants/${restaurantId}/availability`,
            { headers: { 'Cache-Control': 'no-cache' } },
          );
          if (!active || sequence !== requestSequence) return;
          if (
            Number(availability.data?.restaurantId) === restaurantId &&
            availability.data?.available === true
          ) clearSystemBlockState();
          return;
        }

        // Preserve the admin's existing billing recovery experience. An
        // overdue invoice alone must NOT override a temporary SUPER_ADMIN
        // authorization: the backend's access decision takes precedence.
        const response = await api.get('/billing/invoices');
        if (!active || sequence !== requestSequence) return;
        const invoices = Array.isArray(response?.data)
          ? response.data
          : Array.isArray(response?.data?.invoices)
            ? response.data.invoices
            : [];
        const blockingInvoice = findBlockingInvoice(invoices);
        if (!blockingInvoice) {
          // A manual suspension is never cleared by the absence of an invoice.
          if (getSystemBlockState()?.reason !== 'MANUAL') clearSystemBlockState();
          return;
        }

        const availability = await api.get<{ restaurantId?: number; available?: boolean }>(
          `/restaurants/${restaurantId}/availability`,
          { headers: { 'Cache-Control': 'no-cache' } },
        );
        if (!active || sequence !== requestSequence) return;
        if (Number(availability.data?.restaurantId) !== restaurantId) return;

        if (availability.data?.available === true) {
          // Only the backend can authorize operation during a temporary grant.
          // An overdue invoice remains overdue, without changing payment data.
          clearSystemBlockState();
        } else if (availability.data?.available === false) {
          // The ADMIN has access to their own invoice data; the public
          // availability endpoint never needs to disclose financial details.
          // Do not overwrite a manual suspension with a financial reason.
          if (getSystemBlockState()?.reason === 'MANUAL') return;
          setSystemBlockState({
            reason: 'BILLING',
            message: 'Sistema bloqueado por inadimplência',
            invoiceId: blockingInvoice.id ?? null,
            paymentLink: blockingInvoice.paymentLink || null,
            dueDate: blockingInvoice.dueDate ? String(blockingInvoice.dueDate) : null,
            restaurantId,
          });
        }
      } catch {
        // Do not clear an existing restriction on network errors.
        // A blocked API response may update the stored state via interceptor.
      } finally {
        checking = false;
        if (active && sequence === requestSequence) {
          setBlockState(getSystemBlockState());
          setIsCheckingBilling(false);
        }
      }
    };

    void validateBillingBlock();
    const timer = window.setInterval(() => void validateBillingBlock(), 30_000);
    const onFocus = () => void validateBillingBlock();
    window.addEventListener('focus', onFocus);
    return () => {
      active = false;
      requestSequence += 1;
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [isLoading, restaurantId, role]);

  if (isLoading || isCheckingBilling) return <RouteLoading />;
  if (blockState?.blocked) return <RouteLoading />;
  return <Outlet />;
}

export default function AppRoutes() {
  return (
    <BrowserRouter>
      <LegacyRestaurantLink>
      <CustomDomainTenantProvider>
      <SuperAdminSessionBoundary>
        <BrowserTabBranding />
        <Suspense fallback={<RouteLoading />}>
          <DeliveryCustomerAlertLayer />
          <SystemAvailabilityGate>
            <Routes>
              <Route element={<PageTransition />}>
                <Route path="/" element={<RootPublicEntry />} />
                <Route path={RESTAURANT_TRIAL_PATH} element={<RootPublicEntry signup />} />
                <Route path="/termos" element={<StaticLegalPageRedirect page="termos" />} />
                <Route path="/termos/" element={<StaticLegalPageRedirect page="termos" />} />
                <Route path="/privacidade" element={<StaticLegalPageRedirect page="privacidade" />} />
                <Route path="/privacidade/" element={<StaticLegalPageRedirect page="privacidade" />} />
                <Route path="/cookies" element={<StaticLegalPageRedirect page="cookies" />} />
                <Route path="/cookies/" element={<StaticLegalPageRedirect page="cookies" />} />
                <Route path="/super_admin/login" element={<Login />} />
                <Route path="/nfc/cliente/:token" element={<NfcCustomerReadOnlyPage />} />
                <Route path="/nfc/:token" element={<NfcIntakePage />} />
                <Route path="/:restaurantSlug/nfc/:token" element={<NfcIntakePage />} />
                <Route path="/:restaurantSlug/admin/:accessKey" element={<AdminPortalEntry />} />
                <Route element={<RouteAuthorizationGuard />}>
                  <Route path="/:restaurantSlug/login" element={<Login />} />
                  <Route
                    path="/pedidos"
                    element={
                      <CustomDomainRoute fallback={<Navigate to={TENANT_REQUIRED_PATH} replace />}>
                        <GuestOrdersPage />
                      </CustomDomainRoute>
                    }
                  />
                  <Route
                    path="/pedido/:orderPublicId/pagamento"
                    element={
                      <CustomDomainRoute fallback={<Navigate to={TENANT_REQUIRED_PATH} replace />}>
                        <OrderPixPaymentPage />
                      </CustomDomainRoute>
                    }
                  />
                  <Route path="/:restaurantSlug/register" element={<Register />} />
                  <Route path="/:restaurantSlug/recover-password" element={<RecoverPassword />} />
                  <Route path="/recover-password" element={<RecoverPassword />} />
                  <Route path="/:restaurantSlug/team" element={<Login />} />
                  <Route path="/:restaurantSlug/admin" element={<AdminPortalLoginGate />} />
                  <Route path="/:restaurantSlug/termos" element={<TenantLegalPageRedirect page="termos" />} />
                  <Route path="/:restaurantSlug/termos/" element={<TenantLegalPageRedirect page="termos" />} />
                  <Route path="/:restaurantSlug/privacidade" element={<TenantLegalPageRedirect page="privacidade" />} />
                  <Route path="/:restaurantSlug/privacidade/" element={<TenantLegalPageRedirect page="privacidade" />} />
                  <Route path="/:restaurantSlug/cookies" element={<TenantLegalPageRedirect page="cookies" />} />
                  <Route path="/:restaurantSlug/cookies/" element={<TenantLegalPageRedirect page="cookies" />} />
                  <Route path="/system-maintenance" element={<SystemMaintenancePage />} />
                  <Route path={TENANT_REQUIRED_PATH} element={<TenantRequiredPage />} />
                  <Route path="/:restaurantSlug" element={<RestaurantMenuGate />} />
                  <Route path="/:restaurantSlug/pedidos" element={<GuestOrdersPage />} />
                  <Route
                    path="/:restaurantSlug/pedido/:orderPublicId/pagamento"
                    element={<OrderPixPaymentPage />}
                  />
                  <Route path="/:restaurantSlug/mesa/:tableNumber" element={<DigitalMenu />} />
                  <Route path="/orders/:id/tracking" element={<DeliveryTrackingPage />} />
                  <Route path="/orders/:id/delivered" element={<DeliveredOrderPage />} />
                  <Route path="/orders/:id/chat" element={<DeliveryChatPage />} />

                  <Route element={<RequireAuth />}>
                    <Route path="/change-password" element={<ChangePasswordPage />} />
                    <Route path="/system-blocked" element={<SystemBlockedPage />} />

                    <Route element={<BillingGate />}>
                      <Route path="/profile" element={<UserProfile />} />
                      <Route path="/admin/profile" element={<AdminProfile />} />
                      <Route
                        path="/admin"
                        element={
                          <AdminAiLayer>
                            <AdminDashboard />
                          </AdminAiLayer>
                        }
                      />
                      <Route
                        path="/admin/configuracoes"
                        element={<Navigate to="/admin?settings=brand" replace />}
                      />
                      <Route element={<EmployeeOnboardingBoundary />}>
                        <Route path="/courier" element={<CourierDashboard />} />
                        <Route path="/kitchen" element={<KitchenPage />} />
                        <Route path="/waiter" element={<WaiterPage />} />
                        <Route path="/attendant" element={<AttendantPage />} />
                      </Route>
                    </Route>
                  </Route>

                  <Route element={<RequireAuth />}>
                    <Route path="/super_admin" element={<SuperAdminPage />} />
                    <Route path="/super_admin/*" element={<SuperAdminPage />} />
                  </Route>
                </Route>

                <Route
                  path="/login"
                  element={
                    <CustomDomainRoute fallback={<LegacyLoginRedirect />}>
                      <Login />
                    </CustomDomainRoute>
                  }
                />
                <Route
                  path="/register"
                  element={
                    <CustomDomainRoute fallback={<Navigate to={TENANT_REQUIRED_PATH} replace />}>
                      <Register />
                    </CustomDomainRoute>
                  }
                />
                <Route
                  path="/mesa/:tableNumber"
                  element={
                    <CustomDomainRoute fallback={<LegacyTableQrRedirect />}>
                      <DigitalMenu />
                    </CustomDomainRoute>
                  }
                />
                <Route path="*" element={<Navigate to={TENANT_REQUIRED_PATH} replace />} />
              </Route>
            </Routes>
          </SystemAvailabilityGate>
        </Suspense>
      </SuperAdminSessionBoundary>
      </CustomDomainTenantProvider>
      </LegacyRestaurantLink>
    </BrowserRouter>
  );
}
