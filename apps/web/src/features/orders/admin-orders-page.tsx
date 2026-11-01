import { adminOrderQuerySchema, orderStatusSchema, type AdminOrderSummary } from '@bk-mart/shared';
import { useMemo, type ReactNode } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router';
import { Pagination } from '@/components/pagination';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatDateTime, formatPrice } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useAdminOrders } from './admin-api';
import { STATUS_LABELS } from './order-status';
import { NextStepButton } from './admin-status-actions';
import { OrderStatusBadge } from './order-status-badge';

const selectClass =
  'h-9 w-full rounded-md border border-input bg-card px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50';

/**
 * Opens the admin order page, passing the email along because the detail API does not return
 * it, and the current list URL so "Back" keeps the filters.
 */
function OrderLink({ order, children }: { order: AdminOrderSummary; children: ReactNode }) {
  const location = useLocation();
  return (
    <Link
      to={`/admin/orders/${order.id}`}
      state={{ customerEmail: order.customerEmail, from: location.pathname + location.search }}
      className="font-semibold hover:text-primary hover:underline"
    >
      {children}
    </Link>
  );
}

export function AdminOrdersPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  // The URL holds the filters, so Back and shared links keep them.
  const { query, ignoredParams } = useMemo(() => {
    const parsed = adminOrderQuerySchema.safeParse(Object.fromEntries(searchParams));
    return parsed.success
      ? { query: parsed.data, ignoredParams: false }
      : { query: adminOrderQuerySchema.parse({}), ignoredParams: true };
  }, [searchParams]);

  // ISO dates compare correctly as strings. The API compares them with created_at in the
  // database's time zone, so an order placed just after midnight in Vietnam may count as the day before.
  const rangeError =
    query.from && query.to && query.from > query.to
      ? 'The start date is after the end date.'
      : null;
  const orders = useAdminOrders(query, { enabled: !rangeError });

  const updateParams = (patch: Record<string, string | undefined>) => {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(patch)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    if (!('page' in patch)) next.delete('page');
    setSearchParams(next);
  };

  const hasFilters = Boolean(query.status || query.from || query.to);
  const totalPages = orders.data ? Math.max(1, Math.ceil(orders.data.total / query.pageSize)) : 1;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-2xl font-semibold">Orders</h1>
        {orders.data && !rangeError && (
          <p className="text-sm text-muted-foreground">
            {orders.data.total} {orders.data.total === 1 ? 'order' : 'orders'}
          </p>
        )}
      </div>

      <div className="grid gap-3 rounded-xl border bg-card p-4 shadow-xs sm:grid-cols-[repeat(3,minmax(0,1fr))_auto] sm:items-end">
        <div className="space-y-1.5">
          <Label htmlFor="status">Status</Label>
          <select
            id="status"
            className={selectClass}
            value={query.status ?? ''}
            onChange={(event) => updateParams({ status: event.target.value || undefined })}
          >
            <option value="">All statuses</option>
            {orderStatusSchema.options.map((status) => (
              <option key={status} value={status}>
                {STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="from">From</Label>
          <Input
            id="from"
            type="date"
            className="bg-card"
            value={query.from ?? ''}
            max={query.to}
            onChange={(event) => updateParams({ from: event.target.value || undefined })}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="to">To</Label>
          <Input
            id="to"
            type="date"
            className="bg-card"
            value={query.to ?? ''}
            min={query.from}
            onChange={(event) => updateParams({ to: event.target.value || undefined })}
          />
        </div>
        <Button variant="ghost" disabled={!hasFilters} onClick={() => setSearchParams({})}>
          Clear filters
        </Button>
        {rangeError && <p className="text-sm text-destructive sm:col-span-4">{rangeError}</p>}
      </div>

      {ignoredParams && (
        <p className="text-sm text-muted-foreground">
          Some filters in this link were not valid and have been ignored.
        </p>
      )}

      {!rangeError && orders.isPending && (
        <p className="text-muted-foreground">Loading orders...</p>
      )}

      {orders.isError && (
        <div className="space-y-2">
          <p className="text-destructive">Could not load orders: {orders.error.message}</p>
          <Button variant="outline" size="sm" onClick={() => void orders.refetch()}>
            Try again
          </Button>
        </div>
      )}

      {orders.data && !rangeError && orders.data.items.length === 0 && (
        <div className="rounded-xl border border-dashed bg-card py-12 text-center">
          <p className="font-medium">No orders match these filters.</p>
          {query.page > 1 && (
            <Button variant="link" onClick={() => updateParams({ page: undefined })}>
              Go to the first page
            </Button>
          )}
        </div>
      )}

      {orders.data && !rangeError && orders.data.items.length > 0 && (
        <div className={cn('space-y-4', orders.isPlaceholderData && 'opacity-60')}>
          <div className="hidden overflow-hidden rounded-xl border bg-card shadow-xs md:block">
            <table className="w-full text-sm">
              <thead className="bg-muted/60 text-left text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 font-medium">Order</th>
                  <th className="px-4 py-3 font-medium">Placed</th>
                  <th className="px-4 py-3 font-medium">Customer</th>
                  <th className="px-4 py-3 text-right font-medium">Items</th>
                  <th className="px-4 py-3 text-right font-medium">Total</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">
                    <span className="sr-only">Next step</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {orders.data.items.map((order) => (
                  <tr key={order.id} className="hover:bg-muted/40">
                    <td className="px-4 py-3">
                      <OrderLink order={order}>#{order.id}</OrderLink>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {formatDateTime(order.createdAt)}
                    </td>
                    <td className="max-w-56 truncate px-4 py-3">{order.customerEmail}</td>
                    <td className="px-4 py-3 text-right">{order.itemCount}</td>
                    <td className="px-4 py-3 text-right font-medium">{formatPrice(order.total)}</td>
                    <td className="px-4 py-3">
                      <OrderStatusBadge status={order.status} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <NextStepButton id={order.id} status={order.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="space-y-3 md:hidden">
            {orders.data.items.map((order) => (
              <li key={order.id} className="space-y-2 rounded-xl border bg-card p-4 shadow-xs">
                <div className="flex items-center justify-between gap-2">
                  <OrderLink order={order}>Order #{order.id}</OrderLink>
                  <OrderStatusBadge status={order.status} />
                </div>
                <p className="truncate text-sm">{order.customerEmail}</p>
                <div className="flex items-baseline justify-between text-sm">
                  <span className="text-muted-foreground">{formatDateTime(order.createdAt)}</span>
                  <span className="font-medium">{formatPrice(order.total)}</span>
                </div>
                <NextStepButton id={order.id} status={order.status} />
              </li>
            ))}
          </ul>

          <Pagination
            page={query.page}
            totalPages={totalPages}
            onPageChange={(page) => updateParams({ page: String(page) })}
          />
        </div>
      )}
    </section>
  );
}
