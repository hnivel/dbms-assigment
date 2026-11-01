import type { UserRole } from '@bk-mart/shared';
import { Link, Navigate, Outlet, useLocation } from 'react-router';
import { useCurrentUser } from './api';

interface RequireAuthProps {
  /** When set, only users with this role may see the nested routes. */
  role?: UserRole;
}

/** Layout route: guests are sent to the login page and come back afterwards. */
export function RequireAuth({ role }: RequireAuthProps) {
  const { data: user, isPending, isError, error } = useCurrentUser();
  const location = useLocation();

  if (isPending) return <p className="text-muted-foreground">Loading...</p>;
  if (isError)
    return <p className="text-destructive">Could not check your session: {error.message}</p>;

  if (!user) {
    const from = location.pathname + location.search;
    return <Navigate to="/login" replace state={{ from }} />;
  }

  if (role && user.role !== role) {
    return (
      <div className="mt-16 text-center">
        <h1 className="text-2xl font-semibold">Access denied</h1>
        <p className="mt-1 text-muted-foreground">You do not have permission to see this page.</p>
        <Link to="/" className="mt-2 inline-block text-primary underline">
          Back to the shop
        </Link>
      </div>
    );
  }

  return <Outlet />;
}

/** Layout route for login and register: a logged-in user has nothing to do there. */
export function GuestOnly() {
  const { data: user, isPending } = useCurrentUser();
  const location = useLocation();

  if (isPending) return <p className="text-muted-foreground">Loading...</p>;
  if (user) {
    const from = (location.state as { from?: string } | null)?.from;
    return <Navigate to={from ?? '/'} replace />;
  }
  return <Outlet />;
}
