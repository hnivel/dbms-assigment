import { Link, useLocation, useParams } from 'react-router';
import { NotFoundPage } from '@/pages/not-found-page';
import { useAdminOrder } from './admin-api';
import { StatusPanel } from './admin-status-actions';
import {
  OrderHeader,
  OrderItemsCard,
  OrderLoader,
  PaymentCard,
  ShippingCard,
} from './order-sections';

export function AdminOrderDetailPage() {
  const params = useParams();
  const location = useLocation();
  const id = Number(params.id);
  const order = useAdminOrder(id);
  // Passed by the order list: the detail API does not say who placed the order, and `from`
  // keeps the list's filters for the way back.
  const { customerEmail, from } =
    (location.state as { customerEmail?: string; from?: string } | null) ?? {};

  if (!Number.isInteger(id) || id < 1) return <NotFoundPage />;

  return (
    <OrderLoader query={order}>
      {(data) => (
        <article className="space-y-6">
          <Link
            to={from ?? '/admin/orders'}
            className="text-sm text-muted-foreground hover:text-foreground"
          >
            &larr; Back to orders
          </Link>

          <OrderHeader
            order={data}
            details={
              customerEmail && (
                <p className="text-sm">
                  <span className="text-muted-foreground">Customer:</span> {customerEmail}
                </p>
              )
            }
          />

          <div className="grid gap-6 lg:grid-cols-[1fr_18rem] lg:items-start">
            <OrderItemsCard order={data} />
            <div className="space-y-6">
              <StatusPanel order={data} />
              <ShippingCard order={data} />
              <PaymentCard order={data} />
            </div>
          </div>
        </article>
      )}
    </OrderLoader>
  );
}
