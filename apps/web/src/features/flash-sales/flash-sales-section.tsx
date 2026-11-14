import type { FlashSale } from '@bk-mart/shared';
import { Zap } from 'lucide-react';
import { Link, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useCurrentUser } from '@/features/auth/api';
import { formatPrice } from '@/lib/format';
import { useActiveFlashSales, useBuyFlashSale } from './api';
import { Countdown } from './countdown';

function FlashSaleCard({ sale }: { sale: FlashSale }) {
  const { data: user } = useCurrentUser();
  const buy = useBuyFlashSale();
  const navigate = useNavigate();
  const soldOut = sale.remaining <= 0;
  const soldShare = sale.quantity > 0 ? 1 - sale.remaining / sale.quantity : 1;

  const confirmAndBuy = () => {
    const question = `Buy 1 × ${sale.productName} for ${formatPrice(sale.price)}? It is paid by card right away.`;
    if (!window.confirm(question)) return;
    buy.mutate(sale.id, {
      onSuccess: (order) => navigate(`/orders/${order.id}`, { state: { placed: true } }),
      onError: (error) => toast.error(error.message),
    });
  };

  return (
    <li className="flex flex-col gap-3 rounded-xl border bg-card p-4 shadow-xs">
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="text-muted-foreground">Ends in</span>
        <span className="font-semibold">
          <Countdown endsAt={sale.endsAt} />
        </span>
      </div>
      <Link
        to={`/products/${sale.productId}`}
        className="line-clamp-2 font-medium hover:text-primary hover:underline"
      >
        {sale.productName}
      </Link>
      <p className="text-2xl font-bold text-price">{formatPrice(sale.price)}</p>
      <div className="mt-auto space-y-1">
        <div
          role="meter"
          aria-label="Units sold"
          aria-valuemin={0}
          aria-valuemax={sale.quantity}
          aria-valuenow={sale.quantity - sale.remaining}
          className="h-2 overflow-hidden rounded-full bg-muted"
        >
          <div className="h-full bg-price" style={{ width: `${soldShare * 100}%` }} />
        </div>
        <p className="text-xs text-muted-foreground">
          {soldOut ? 'Sold out' : `${sale.remaining} of ${sale.quantity} left`}
        </p>
      </div>
      {user ? (
        <Button disabled={soldOut || buy.isPending} onClick={confirmAndBuy}>
          {buy.isPending ? 'Buying...' : soldOut ? 'Sold out' : 'Buy now'}
        </Button>
      ) : (
        <Button variant="outline" asChild>
          <Link to="/login" state={{ from: '/' }}>
            Log in to buy
          </Link>
        </Button>
      )}
    </li>
  );
}

/** Home page strip. It is a promotion, so it stays out of the way unless a sale is running. */
export function FlashSalesSection() {
  const sales = useActiveFlashSales();
  if (!sales.data || sales.data.length === 0) return null;

  return (
    <section
      aria-labelledby="flash-sales-heading"
      className="space-y-4 rounded-2xl border border-price/30 bg-price/5 p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="flash-sales-heading" className="flex items-center gap-2 text-xl font-semibold">
          <Zap aria-hidden className="size-5 fill-price text-price" />
          Flash sale
        </h2>
        <p className="text-sm text-muted-foreground">Limited units, one per purchase</p>
      </div>
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {sales.data.map((sale) => (
          <FlashSaleCard key={sale.id} sale={sale} />
        ))}
      </ul>
    </section>
  );
}
