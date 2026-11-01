import type { OrderStatus } from '@bk-mart/shared';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';

const STATUS_LABELS: Record<OrderStatus, string> = {
  pending: 'Pending',
  paid: 'Paid',
  shipped: 'Shipped',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

const STATUS_CLASSES: Record<OrderStatus, string> = {
  pending: 'bg-warning/10 text-warning',
  paid: 'bg-primary/10 text-primary',
  shipped: 'bg-secondary text-secondary-foreground',
  delivered: 'bg-success/10 text-success',
  cancelled: 'bg-muted text-muted-foreground',
};

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  return (
    <span
      className={cn(
        'inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium',
        STATUS_CLASSES[status],
      )}
    >
      {STATUS_LABELS[status]}
    </span>
  );
}

/** The normal path of an order; a cancelled order leaves it and has no progress to show. */
const STEPS: OrderStatus[] = ['pending', 'paid', 'shipped', 'delivered'];

export function OrderProgress({ status }: { status: OrderStatus }) {
  if (status === 'cancelled') return null;
  const current = STEPS.indexOf(status);

  return (
    <ol className="flex" aria-label="Order progress">
      {STEPS.map((step, index) => {
        const done = index <= current;
        return (
          <li
            key={step}
            className={cn('flex items-start', index > 0 && 'flex-1')}
            aria-current={index === current ? 'step' : undefined}
          >
            {index > 0 && (
              // mt-3.5 puts the connector level with the middle of the 7-unit circle.
              <span
                aria-hidden
                className={cn('mx-2 mt-3.5 h-0.5 flex-1', done ? 'bg-primary' : 'bg-border')}
              />
            )}
            <span className="flex flex-col items-center gap-1">
              <span
                className={cn(
                  'flex size-7 items-center justify-center rounded-full border-2 text-xs font-medium',
                  done
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-card text-muted-foreground',
                )}
              >
                {done ? <Check aria-hidden className="size-4" /> : index + 1}
              </span>
              <span className={cn('text-xs', done ? 'font-medium' : 'text-muted-foreground')}>
                {STATUS_LABELS[step]}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
