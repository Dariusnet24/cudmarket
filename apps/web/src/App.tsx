import { Routes, Route } from 'react-router-dom';
import { AppLayout, ProtectedRoute, PublicLayout } from './components/Layout';
import HomePage from './pages/Home';
import MarketplacePage from './pages/Marketplace';
import ProductDetailPage from './pages/ProductDetail';
import SellerStorePage from './pages/SellerStore';
import LoginPage from './pages/Login';
import RegisterPage from './pages/Register';
import { ForumDetailPage, ForumPage } from './pages/Forum';
import { HowItWorksPage, NotFoundPage, PrivacyPage, SecurityPage, TermsPage } from './pages/InfoPages';
import DashboardPage from './pages/Dashboard';
import OrdersPage from './pages/Orders';
import OrderDetailPage from './pages/OrderDetail';
import WalletPage from './pages/Wallet';
import KycPage from './pages/Kyc';
import AgenciesPage from './pages/Agencies';
import ProfilePage from './pages/Profile';
import NotificationsPage from './pages/Notifications';
import SellerProductsPage from './pages/SellerProducts';
import ProductFormPage from './pages/ProductForm';
import PartnerScanPage from './pages/PartnerScan';
import PartnerOrdersPage from './pages/PartnerOrders';
import PartnerOrderDetailPage from './pages/PartnerOrderDetail';
import PartnerBranchesPage from './pages/PartnerBranches';
import { AppealDetailPage, AppealNewPage, AppealsPage } from './pages/Appeals';
import AdminKycPage from './pages/admin/AdminKyc';
import { AdminDepositsPage, AdminWithdrawalsPage } from './pages/admin/AdminFinance';
import { AdminOrderDetailPage, AdminOrdersPage } from './pages/admin/AdminOrders';
import { AdminProductsPage, AdminSellersPage, AdminUsersPage } from './pages/admin/AdminCommunity';
import { AdminAppealsPage, AdminAuditPage, AdminForumPage, AdminPartnersPage } from './pages/admin/AdminModeration';
import AdminSettingsPage from './pages/admin/AdminSettings';

const ADMIN_ROLES = ['MASTER', 'SUBADMIN'];

export default function App() {
  return (
    <Routes>
      <Route element={<PublicLayout />}>
        <Route index element={<HomePage />} />
        <Route path="marketplace" element={<MarketplacePage />} />
        <Route path="product/:slug" element={<ProductDetailPage />} />
        <Route path="seller/:slug" element={<SellerStorePage />} />
        <Route path="forum" element={<ForumPage />} />
        <Route path="forum/:id" element={<ForumDetailPage />} />
        <Route path="how-it-works" element={<HowItWorksPage />} />
        <Route path="security" element={<SecurityPage />} />
        <Route path="terms" element={<TermsPage />} />
        <Route path="privacy" element={<PrivacyPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>

      <Route path="login" element={<LoginPage />} />
      <Route path="register" element={<RegisterPage />} />

      <Route
        path="app"
        element={
          <ProtectedRoute>
            <AppLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<DashboardPage />} />
        <Route path="orders" element={<OrdersPage />} />
        <Route path="orders/:id" element={<OrderDetailPage />} />
        <Route path="wallet" element={<WalletPage />} />
        <Route path="agencies" element={<AgenciesPage />} />
        <Route path="kyc" element={<KycPage />} />
        <Route path="appeals" element={<AppealsPage />} />
        <Route path="appeals/new" element={<AppealNewPage />} />
        <Route path="appeals/:id" element={<AppealDetailPage />} />
        <Route path="profile" element={<ProfilePage />} />
        <Route path="notifications" element={<NotificationsPage />} />

        <Route
          path="seller/products"
          element={
            <ProtectedRoute roles={['SELLER']}>
              <SellerProductsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="seller/products/new"
          element={
            <ProtectedRoute roles={['SELLER']}>
              <ProductFormPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="seller/products/:id/edit"
          element={
            <ProtectedRoute roles={['SELLER']}>
              <ProductFormPage />
            </ProtectedRoute>
          }
        />

        <Route
          path="partner/scan"
          element={
            <ProtectedRoute roles={['PARTNER']}>
              <PartnerScanPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="partner/orders"
          element={
            <ProtectedRoute roles={['PARTNER']}>
              <PartnerOrdersPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="partner/orders/:id"
          element={
            <ProtectedRoute roles={['PARTNER']}>
              <PartnerOrderDetailPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="partner/branches"
          element={
            <ProtectedRoute roles={['PARTNER']}>
              <PartnerBranchesPage />
            </ProtectedRoute>
          }
        />

        <Route
          path="admin/kyc"
          element={
            <ProtectedRoute roles={ADMIN_ROLES}>
              <AdminKycPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="admin/deposits"
          element={
            <ProtectedRoute roles={ADMIN_ROLES}>
              <AdminDepositsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="admin/withdrawals"
          element={
            <ProtectedRoute roles={ADMIN_ROLES}>
              <AdminWithdrawalsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="admin/orders"
          element={
            <ProtectedRoute roles={ADMIN_ROLES}>
              <AdminOrdersPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="admin/orders/:id"
          element={
            <ProtectedRoute roles={ADMIN_ROLES}>
              <AdminOrderDetailPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="admin/users"
          element={
            <ProtectedRoute roles={ADMIN_ROLES}>
              <AdminUsersPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="admin/products"
          element={
            <ProtectedRoute roles={ADMIN_ROLES}>
              <AdminProductsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="admin/sellers"
          element={
            <ProtectedRoute roles={ADMIN_ROLES}>
              <AdminSellersPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="admin/appeals"
          element={
            <ProtectedRoute roles={ADMIN_ROLES}>
              <AdminAppealsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="admin/partners"
          element={
            <ProtectedRoute roles={ADMIN_ROLES}>
              <AdminPartnersPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="admin/forum"
          element={
            <ProtectedRoute roles={ADMIN_ROLES}>
              <AdminForumPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="admin/audit"
          element={
            <ProtectedRoute roles={ADMIN_ROLES}>
              <AdminAuditPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="admin/settings"
          element={
            <ProtectedRoute roles={['MASTER']}>
              <AdminSettingsPage />
            </ProtectedRoute>
          }
        />
      </Route>
    </Routes>
  );
}
