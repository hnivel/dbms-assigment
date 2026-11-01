import { createBrowserRouter } from 'react-router';
import { AppLayout } from '@/components/layout/app-layout';
import { GuestOnly, RequireAuth } from '@/features/auth/require-auth';
import { LoginPage } from '@/features/auth/login-page';
import { RegisterPage } from '@/features/auth/register-page';
import { CartPage } from '@/features/cart/cart-page';
import { HomePage } from '@/features/catalog/home-page';
import { ProductDetailPage } from '@/features/catalog/product-detail-page';
import { ProductsPage } from '@/features/catalog/products-page';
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
        children: [{ path: '/cart', element: <CartPage /> }],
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
