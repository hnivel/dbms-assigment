import type { OrderDetail } from '@bk-mart/shared';
import type { UseQueryResult } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { AddressText } from '@/features/account/address-text';
import { ApiError } from '@/lib/api-client';
import { formatDateTime, formatPrice } from '@/lib/format';
import { NotFoundPage } from '@/pages/not-found-page';
import { OrderProgress, OrderStatusBadge } from './order-status-badge';

const cardClass = 'rounded-2xl border bg-card p-4 shadow-xs sm:p-6';

/** Loading, error and not-found states shared by the customer and admin order pages. */
export function OrderLoader({
  query,
  children,
}: {
  query: UseQueryResult<OrderDetail>;
  children: (order: OrderDetail) => ReactNode;
}) {
  if (query.isPending) return <p className="text-muted-foreground">Loading order...</p>;
  if (query.isError) {
    if (query.error instanceof ApiError && query.error.status === 404) return <NotFoundPage />;
    return (
      <div className="space-y-2">
        <p className="text-destructive">Could not load this order: {query.error.message}</p>
        <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
          Try again
        </Button>
      </div>
    );
  }
  return children(query.data);
}

export function OrderHeader({
  order,
  details,
  actions,
}: {
  order: OrderDetail;
  /** Extra lines under the date, e.g. the customer on the admin page. */
  details?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className={`space-y-6 ${cardClass}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-semibold">Order #{order.id}</h1>
            <OrderStatusBadge status={order.status} />
          </div>
          <p className="text-sm text-muted-foreground">
            Placed on {formatDateTime(order.createdAt)}
          </p>
          {details}
        </div>
        {actions}
      </div>
      {order.status === 'cancelled' ? (
        <p className="text-sm text-muted-foreground">
          This order was cancelled and its items went back into stock.
        </p>
      ) : (
        <OrderProgress status={order.status} />
      )}
    </header>
  );
}

export function OrderItemsCard({
  order,
  showReviewLinks = false,
}: {
  order: OrderDetail;
  /** Customers get a review link once the order is delivered. */
  showReviewLinks?: boolean;
}) {
  return (
    <section aria-labelledby="items-heading" className={cardClass}>
      <h2 id="items-heading" className="mb-2 text-lg font-semibold">
        Items
      </h2>
      <ul className="divide-y">
        {order.items.map((item) => (
          <li key={item.productId} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
            <div className="min-w-0 flex-1 basis-48">
              <Link
                to={`/products/${item.productId}`}
                className="font-medium hover:text-primary hover:underline"
              >
                {item.name}
              </Link>
              <p className="text-sm text-muted-foreground">
                {item.quantity} × {formatPrice(item.unitPrice)}
              </p>
            </div>
            {showReviewLinks && order.status === 'delivered' && (
              <Link
                to={`/products/${item.productId}`}
                className="text-sm text-primary hover:underline"
              >
                Write a review
              </Link>
            )}
            <span className="ml-auto w-32 text-right font-medium">
              {formatPrice(item.lineTotal)}
            </span>
          </li>
        ))}
      </ul>
      <div className="flex items-baseline justify-between border-t pt-3 font-semibold">
        <span>Total</span>
        <span className="text-xl text-price">{formatPrice(order.total)}</span>
      </div>
    </section>
  );
}

const PAYMENT_METHODS: Record<string, string> = { card: 'Card', cod: 'Cash on delivery' };
const PAYMENT_STATUSES: Record<string, string> = {
  succeeded: 'Paid',
  failed: 'Failed',
  refunded: 'Refunded',
};

function PaymentInfo({ order }: { order: OrderDetail }) {
  const { payment } = order;
  if (!payment) {
    return (
      <p className="text-sm text-muted-foreground">
        {order.status === 'cancelled' ? 'No payment was taken.' : 'Cash on delivery, not paid yet.'}
      </p>
    );
  }
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
      <dt className="text-muted-foreground">Method</dt>
      <dd>{PAYMENT_METHODS[payment.method] ?? payment.method}</dd>
      <dt className="text-muted-foreground">Status</dt>
      <dd>{PAYMENT_STATUSES[payment.status] ?? payment.status}</dd>
      {payment.paidAt && (
        <>
          <dt className="text-muted-foreground">Paid at</dt>
          <dd>{formatDateTime(payment.paidAt)}</dd>
        </>
      )}
    </dl>
  );
}

export function PaymentCard({ order }: { order: OrderDetail }) {
  return (
    <section aria-labelledby="payment-heading" className={`space-y-3 ${cardClass}`}>
      <h2 id="payment-heading" className="text-lg font-semibold">
        Payment
      </h2>
      <PaymentInfo order={order} />
    </section>
  );
}

/** Shows the copy of the address taken at checkout, so later edits to the address book do not change it. */
export function ShippingCard({ order }: { order: OrderDetail }) {
  return (
    <section aria-labelledby="shipping-heading" className={`space-y-3 ${cardClass}`}>
      <h2 id="shipping-heading" className="text-lg font-semibold">
        Delivery address
      </h2>
      {order.shippingAddress ? (
        <AddressText address={order.shippingAddress} />
      ) : (
        <p className="text-sm text-muted-foreground">This order was placed without an address.</p>
      )}
    </section>
  );
}
