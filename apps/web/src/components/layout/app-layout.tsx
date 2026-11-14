import { Search, ShoppingBag, ShoppingCart } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, NavLink, Outlet, useNavigate, useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useCurrentUser, useLogout } from '@/features/auth/api';
import { useCart } from '@/features/cart/api';
import { cn } from '@/lib/utils';

const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  cn('text-sm hover:text-primary', isActive ? 'font-medium text-primary' : 'text-muted-foreground');

/** Search box that sends the keyword to the product listing, keeping its other filters out of the way. */
function SearchForm({ initialKeyword }: { initialKeyword: string }) {
  const navigate = useNavigate();
  const [keyword, setKeyword] = useState(initialKeyword);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const q = keyword.trim();
    navigate(q ? `/products?q=${encodeURIComponent(q)}` : '/products');
  };

  return (
    <form
      onSubmit={submit}
      role="search"
      // Own full-width row on phones, between the logo and the account links from sm up.
      className="relative order-last w-full sm:order-none sm:w-auto sm:max-w-md sm:flex-1"
    >
      <Search
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        type="search"
        value={keyword}
        onChange={(event) => setKeyword(event.target.value)}
        placeholder="Search phones, laptops, headphones..."
        aria-label="Search products"
        className="rounded-full bg-muted pl-9 focus-visible:bg-card"
      />
    </form>
  );
}

function CartLink() {
  const { data: cart } = useCart();
  const count = cart?.itemCount ?? 0;
  return (
    <Button variant="ghost" size="sm" asChild>
      <Link to="/cart" aria-label={`Cart, ${count} ${count === 1 ? 'item' : 'items'}`}>
        <ShoppingCart />
        {count > 0 && (
          <span className="rounded-full bg-price px-1.5 text-xs font-medium text-white">
            {count}
          </span>
        )}
      </Link>
    </Button>
  );
}

function HeaderSearch() {
  const [params] = useSearchParams();
  const q = params.get('q') ?? '';
  // Re-mount when the keyword changes elsewhere (e.g. "Clear all filters") so the box follows the URL.
  return <SearchForm key={q} initialKeyword={q} />;
}

export function AppLayout() {
  const { data: user } = useCurrentUser();
  const logout = useLogout();
  const navigate = useNavigate();

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-10 border-b bg-card shadow-xs">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <Link to="/" className="flex items-center gap-2 text-lg font-bold text-primary">
            <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <ShoppingBag aria-hidden className="size-4.5" />
            </span>
            BK Mart
          </Link>
          <nav className="flex items-center gap-4">
            <NavLink to="/products" className={navLinkClass}>
              Products
            </NavLink>
            {user && (
              <NavLink to="/orders" className={navLinkClass}>
                Orders
              </NavLink>
            )}
            {user?.role === 'admin' && (
              <NavLink to="/admin" className={navLinkClass}>
                Admin
              </NavLink>
            )}
          </nav>
          <HeaderSearch />
          <div className="ml-auto flex items-center gap-3 text-sm">
            {user ? (
              <>
                <CartLink />
                <Link to="/profile" className="text-muted-foreground hover:text-primary">
                  Hi, {user.fullName}
                  {user.role === 'admin' && (
                    <span className="ml-2 rounded bg-secondary px-1.5 py-0.5 text-xs text-secondary-foreground">
                      admin
                    </span>
                  )}
                </Link>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={logout.isPending}
                  onClick={() => logout.mutate(undefined, { onSuccess: () => navigate('/') })}
                >
                  Log out
                </Button>
              </>
            ) : (
              <>
                <Button variant="ghost" size="sm" asChild>
                  <Link to="/login">Log in</Link>
                </Button>
                <Button size="sm" asChild>
                  <Link to="/register">Sign up</Link>
                </Button>
              </>
            )}
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">
        <Outlet />
      </main>
    </div>
  );
}
