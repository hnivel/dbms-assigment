import type { OrderDetail } from '@bk-mart/shared';
import { CircleCheck } from 'lucide-react';
import { Link, useLocation, useParams } from 'react-router';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api-client';
import { formatDateTime, formatPrice } from '@/lib/format';
import { NotFoundPage } from '@/pages/not-found-page';
import { useCancelOrder, useOrder } from './api';
import { OrderProgress, OrderStatusBadge } from './order-status-badge';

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
        {order.status === 'cancelled' ? 'No payment was taken.' : 'Pay in cash on delivery.'}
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

/** Only pending (cash on delivery) orders can be cancelled by the customer; the API enforces it. */
function CancelOrderButton({ id }: { id: number }) {
  const cancel = useCancelOrder(id);

  const confirmAndCancel = () => {
    if (!window.confirm('Cancel this order? Its items go back into stock.')) return;
    cancel.mutate(undefined, {
      onSuccess: () => toast.success(`Order #${id} cancelled`),
      onError: (error) => toast.error(error.message),
    });
  };

  return (
    <Button
      variant="outline"
      className="border-destructive/40 text-destructive hover:bg-destructive/5 hover:text-destructive"
      disabled={cancel.isPending}
      onClick={confirmAndCancel}
    >
      {cancel.isPending ? 'Cancelling...' : 'Cancel order'}
    </Button>
  );
}

export function OrderDetailPage() {
  const params = useParams();
  const location = useLocation();
  const id = Number(params.id);
  const order = useOrder(id);
  // Set by checkout when it navigates here.
  const justPlaced = (location.state as { placed?: boolean } | null)?.placed === true;

  if (!Number.isInteger(id) || id < 1) return <NotFoundPage />;
  if (order.isPending) return <p className="text-muted-foreground">Loading order...</p>;
  if (order.isError) {
    if (order.error instanceof ApiError && order.error.status === 404) return <NotFoundPage />;
    return (
      <div className="space-y-2">
        <p className="text-destructive">Could not load this order: {order.error.message}</p>
        <Button variant="outline" size="sm" onClick={() => void order.refetch()}>
          Try again
        </Button>
      </div>
    );
  }

  const { data } = order;

  return (
    <article className="space-y-6">
      <Link to="/orders" className="text-sm text-muted-foreground hover:text-foreground">
        &larr; Back to orders
      </Link>

      {justPlaced && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-xl border border-success/30 bg-success/10 p-4"
        >
          <CircleCheck aria-hidden className="mt-0.5 size-5 shrink-0 text-success" />
          <div>
            <p className="font-medium text-success">Order placed</p>
            <p className="text-sm text-muted-foreground">
              Thank you for shopping at BK Mart. You can follow your order on this page.
            </p>
          </div>
        </div>
      )}

      <header className="space-y-6 rounded-2xl border bg-card p-4 shadow-xs sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-semibold">Order #{data.id}</h1>
              <OrderStatusBadge status={data.status} />
            </div>
            <p className="text-sm text-muted-foreground">
              Placed on {formatDateTime(data.createdAt)}
            </p>
          </div>
          {data.status === 'pending' && <CancelOrderButton id={data.id} />}
        </div>
        {data.status === 'cancelled' ? (
          <p className="text-sm text-muted-foreground">
            This order was cancelled and its items went back into stock.
          </p>
        ) : (
          <OrderProgress status={data.status} />
        )}
      </header>

      <div className="grid gap-6 lg:grid-cols-[1fr_18rem] lg:items-start">
        <section
          aria-labelledby="items-heading"
          className="rounded-2xl border bg-card p-4 shadow-xs sm:p-6"
        >
          <h2 id="items-heading" className="mb-2 text-lg font-semibold">
            Items
          </h2>
          <ul className="divide-y">
            {data.items.map((item) => (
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
                {data.status === 'delivered' && (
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
            <span className="text-xl text-price">{formatPrice(data.total)}</span>
          </div>
        </section>

        <section
          aria-labelledby="payment-heading"
          className="space-y-3 rounded-2xl border bg-card p-4 shadow-xs sm:p-6"
        >
          <h2 id="payment-heading" className="text-lg font-semibold">
            Payment
          </h2>
          <PaymentInfo order={data} />
        </section>
      </div>
    </article>
  );
}
