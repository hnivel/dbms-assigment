import { CircleCheck } from 'lucide-react';
import { Link, useLocation, useParams } from 'react-router';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { NotFoundPage } from '@/pages/not-found-page';
import { useCancelOrder, useOrder } from './api';
import {
  OrderHeader,
  OrderItemsCard,
  OrderLoader,
  PaymentCard,
  ShippingCard,
} from './order-sections';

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

  return (
    <OrderLoader query={order}>
      {(data) => (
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

          <OrderHeader
            order={data}
            actions={data.status === 'pending' && <CancelOrderButton id={data.id} />}
          />

          <div className="grid gap-6 lg:grid-cols-[1fr_18rem] lg:items-start">
            <OrderItemsCard order={data} showReviewLinks />
            <div className="space-y-6">
              <ShippingCard order={data} />
              <PaymentCard order={data} />
            </div>
          </div>
        </article>
      )}
    </OrderLoader>
  );
}
