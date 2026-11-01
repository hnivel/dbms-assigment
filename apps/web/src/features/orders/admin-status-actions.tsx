import type { OrderDetail, OrderStatus } from '@bk-mart/shared';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useUpdateOrderStatus } from './admin-api';
import { ALLOWED_TRANSITIONS, STATUS_LABELS, TRANSITION_ACTIONS, nextStep } from './order-status';

function useMoveOrder(id: number) {
  const update = useUpdateOrderStatus();
  const move = (status: Exclude<OrderStatus, 'pending'>) =>
    update.mutate(
      { id, status },
      {
        onSuccess: () =>
          toast.success(`Order #${id} is now ${STATUS_LABELS[status].toLowerCase()}`),
        onError: (error) => toast.error(error.message),
      },
    );
  return { move, isPending: update.isPending };
}

/** One click to the next step of the normal path, straight from the order list. */
export function NextStepButton({ id, status }: { id: number; status: OrderStatus }) {
  const { move, isPending } = useMoveOrder(id);
  const next = nextStep(status);
  if (!next) return null;

  return (
    <Button size="xs" variant="outline" disabled={isPending} onClick={() => move(next)}>
      {isPending ? 'Saving...' : TRANSITION_ACTIONS[next].label}
    </Button>
  );
}

/** Every move the order can make from where it is, with what each one does. */
export function StatusPanel({ order }: { order: OrderDetail }) {
  const { move, isPending } = useMoveOrder(order.id);
  const targets = ALLOWED_TRANSITIONS[order.status];

  const confirmAndCancel = () => {
    if (!window.confirm(`Cancel order #${order.id}? ${TRANSITION_ACTIONS.cancelled.description}`)) {
      return;
    }
    move('cancelled');
  };

  return (
    <section
      aria-labelledby="status-heading"
      className="space-y-3 rounded-2xl border bg-card p-4 shadow-xs sm:p-6"
    >
      <h2 id="status-heading" className="text-lg font-semibold">
        Update status
      </h2>
      {targets.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          A {STATUS_LABELS[order.status].toLowerCase()} order cannot change any more.
        </p>
      ) : (
        <ul className="space-y-3">
          {targets.map((target) => {
            const action = TRANSITION_ACTIONS[target];
            const cancel = target === 'cancelled';
            return (
              <li key={target} className="space-y-1">
                <Button
                  variant={cancel ? 'outline' : 'default'}
                  className={cn(
                    'w-full',
                    cancel &&
                      'border-destructive/40 text-destructive hover:bg-destructive/5 hover:text-destructive',
                  )}
                  disabled={isPending}
                  onClick={cancel ? confirmAndCancel : () => move(target)}
                >
                  {action.label}
                </Button>
                <p className="text-xs text-muted-foreground">{action.description}</p>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
