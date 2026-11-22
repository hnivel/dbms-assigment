import { createBrowserRouter, Navigate } from 'react-router';
import { AppLayout } from '@/components/layout/app-layout';
import { ProfilePage } from '@/features/account/profile-page';
import { AdminLayout } from '@/features/admin/admin-layout';
import { GuestOnly, RequireAuth } from '@/features/auth/require-auth';
import { LoginPage } from '@/features/auth/login-page';
import { RegisterPage } from '@/features/auth/register-page';
import { CartPage } from '@/features/cart/cart-page';
import { AdminCategoriesPage } from '@/features/catalog/admin-categories-page';
import { AdminNewProductPage, AdminProductPage } from '@/features/catalog/admin-product-page';
import { AdminProductsPage } from '@/features/catalog/admin-products-page';
import { HomePage } from '@/features/catalog/home-page';
import { ProductDetailPage } from '@/features/catalog/product-detail-page';
import { ProductsPage } from '@/features/catalog/products-page';
import { LabPage } from '@/features/lab/lab-page';
import { AdminOrderDetailPage } from '@/features/orders/admin-order-detail-page';
import { AdminOrdersPage } from '@/features/orders/admin-orders-page';
import { CheckoutPage } from '@/features/orders/checkout-page';
import { OrderDetailPage } from '@/features/orders/order-detail-page';
import { OrdersPage } from '@/features/orders/orders-page';
import { AdminFlashSalesPage } from '@/features/flash-sales/admin-flash-sales-page';
import { AdminDashboardPage } from '@/features/stats/admin-dashboard-page';
import { NotFoundPage } from '@/pages/not-found-page';

// Pages that need a session go under `<RequireAuth />` (customer) or
// `<RequireAuth role="admin" />` as layout routes, e.g.
// { element: <RequireAuth />, children: [{ path: '/cart', element: <CartPage /> }] }.
export const router = createBrowserRouter([
  {
    element: <AppLayout />,
    children: [
      { path: '/', element: <HomePage /> },
      { path: '/products', element: <ProductsPage /> },
      { path: '/products/:id', element: <ProductDetailPage /> },
      {
        element: <RequireAuth />,
        children: [
          { path: '/cart', element: <CartPage /> },
          { path: '/checkout', element: <CheckoutPage /> },
          { path: '/orders', element: <OrdersPage /> },
          { path: '/orders/:id', element: <OrderDetailPage /> },
          { path: '/profile', element: <ProfilePage /> },
        ],
      },
      {
        element: <RequireAuth role="admin" />,
        children: [
          {
            path: '/admin',
            element: <AdminLayout />,
            children: [
              { index: true, element: <Navigate to="/admin/dashboard" replace /> },
              { path: 'orders', element: <AdminOrdersPage /> },
              { path: 'orders/:id', element: <AdminOrderDetailPage /> },
              { path: 'products', element: <AdminProductsPage /> },
              { path: 'products/new', element: <AdminNewProductPage /> },
              { path: 'products/:id', element: <AdminProductPage /> },
              { path: 'categories', element: <AdminCategoriesPage /> },
              { path: 'dashboard', element: <AdminDashboardPage /> },
              { path: 'flash-sales', element: <AdminFlashSalesPage /> },
              { path: 'lab', element: <LabPage /> },
            ],
          },
        ],
      },
      {
        element: <GuestOnly />,
        children: [
          { path: '/login', element: <LoginPage /> },
          { path: '/register', element: <RegisterPage /> },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);
