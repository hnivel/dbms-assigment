import { ChevronRight, Package } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { Pagination } from '@/components/pagination';
import { Button } from '@/components/ui/button';
import { formatDateTime, formatPrice } from '@/lib/format';
import { cn } from '@/lib/utils';
import { ORDERS_PAGE_SIZE, useOrders } from './api';
import { OrderStatusBadge } from './order-status-badge';

export function OrdersPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  // In the URL so that Back from an order returns to the same page.
  const requested = Number(searchParams.get('page'));
  const page = Number.isInteger(requested) && requested > 1 ? requested : 1;
  const orders = useOrders(page);

  if (orders.isPending) return <p className="text-muted-foreground">Loading your orders...</p>;
  if (orders.isError) {
    return (
      <div className="space-y-2">
        <p className="text-destructive">Could not load your orders: {orders.error.message}</p>
        <Button variant="outline" size="sm" onClick={() => void orders.refetch()}>
          Try again
        </Button>
      </div>
    );
  }

  const { items, total } = orders.data;

  if (total === 0) {
    return (
      <div className="mx-auto mt-12 max-w-md space-y-4 rounded-2xl border bg-card p-8 text-center shadow-xs">
        <span className="mx-auto flex size-16 items-center justify-center rounded-full bg-secondary">
          <Package aria-hidden className="size-8 text-primary" />
        </span>
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold">No orders yet</h1>
          <p className="text-muted-foreground">Your orders will show up here after checkout.</p>
        </div>
        <Button asChild>
          <Link to="/products">Start shopping</Link>
        </Button>
      </div>
    );
  }

  const totalPages = Math.max(1, Math.ceil(total / ORDERS_PAGE_SIZE));

  return (
    <section className="space-y-4">
      <div className="flex items-baseline justify-between gap-2">
        <h1 className="text-2xl font-semibold">Your orders</h1>
        <p className="text-sm text-muted-foreground">
          {total} {total === 1 ? 'order' : 'orders'}
        </p>
      </div>

      <ul className={cn('space-y-3', orders.isPlaceholderData && 'opacity-60')}>
        {items.map((order) => (
          <li key={order.id}>
            <Link
              to={`/orders/${order.id}`}
              className="group flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border bg-card p-4 shadow-xs transition outline-none hover:border-primary/40 hover:shadow-md focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <div className="min-w-0 flex-1 basis-40 space-y-1">
                <div className="flex items-center gap-2">
                  <span className="font-semibold group-hover:text-primary">Order #{order.id}</span>
                  <OrderStatusBadge status={order.status} />
                </div>
                <p className="text-sm text-muted-foreground">{formatDateTime(order.createdAt)}</p>
              </div>
              <span className="text-sm text-muted-foreground">
                {order.itemCount} {order.itemCount === 1 ? 'item' : 'items'}
              </span>
              <span className="ml-auto font-semibold text-price">{formatPrice(order.total)}</span>
              <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
            </Link>
          </li>
        ))}
      </ul>

      <Pagination
        page={page}
        totalPages={totalPages}
        onPageChange={(next) => setSearchParams(next > 1 ? { page: String(next) } : {})}
      />
    </section>
  );
}
