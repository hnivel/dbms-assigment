import type { OrderStatus } from '@bk-mart/shared';

export const STATUS_LABELS: Record<OrderStatus, string> = {
  pending: 'Pending',
  paid: 'Paid',
  shipped: 'Shipped',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

/** No order can go back to pending, so it is never a target. */
type TargetStatus = Exclude<OrderStatus, 'pending'>;

/**
 * Mirror of ALLOWED_TRANSITIONS in the API's orders service, used only to decide which buttons
 * to show; the API stays the judge and answers 409 to anything else. Worth moving to
 * @bk-mart/shared so both sides read the same table.
 */
export const ALLOWED_TRANSITIONS: Record<OrderStatus, TargetStatus[]> = {
  pending: ['paid', 'cancelled'],
  paid: ['shipped', 'cancelled'],
  shipped: ['delivered'],
  delivered: [],
  cancelled: [],
};

export const TRANSITION_ACTIONS: Record<TargetStatus, { label: string; description: string }> = {
  paid: {
    label: 'Mark as paid',
    description: 'Records the cash payment of a cash-on-delivery order.',
  },
  shipped: { label: 'Mark as shipped', description: 'The order has left the shop.' },
  delivered: {
    label: 'Mark as delivered',
    description: 'The customer has the order and can now review its products.',
  },
  cancelled: {
    label: 'Cancel order',
    description: 'Returns the items to stock. A card or collected cash payment is refunded.',
  },
};

/** The forward step offered straight from the order list; cancelling needs the detail page. */
export const nextStep = (status: OrderStatus): TargetStatus | undefined =>
  ALLOWED_TRANSITIONS[status].find((next) => next !== 'cancelled');
