import type { PaymentMethod } from '@bk-mart/shared';
import { Banknote, CreditCard, TriangleAlert } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { AddressPicker } from '@/features/account/address-picker';
import { useAddresses } from '@/features/account/api';
import { useCart } from '@/features/cart/api';
import { ApiError } from '@/lib/api-client';
import { formatPrice } from '@/lib/format';
import { cn } from '@/lib/utils';
import { usePlaceOrder } from './api';

const PAYMENT_OPTIONS: { value: PaymentMethod; label: string; hint: string; icon: ReactNode }[] = [
  {
    value: 'card',
    label: 'Card',
    hint: 'Paid now (simulated payment)',
    icon: <CreditCard aria-hidden className="size-5" />,
  },
  {
    value: 'cod',
    label: 'Cash on delivery',
    hint: 'Pay when the order arrives',
    icon: <Banknote aria-hidden className="size-5" />,
  },
];

/** Turns the checkout errors the API documents into something the customer can act on. */
function CheckoutError({ error }: { error: Error }) {
  let message: ReactNode = error.message;
  if (error instanceof ApiError) {
    if (error.status === 402) {
      message = 'Your card payment was declined. Nothing was charged and your cart is unchanged.';
    } else if (error.status === 404) {
      message = 'That delivery address no longer exists. Choose another one and try again.';
    } else if (error.status === 409) {
      message = (
        <>
          {error.message}. Your cart has been refreshed;{' '}
          <Link to="/cart" className="font-medium underline">
            update it
          </Link>{' '}
          and try again.
        </>
      );
    } else if (error.status === 429) {
      message = 'Too many checkout attempts. Please wait a minute and try again.';
    }
  }
  return (
    <div
      role="alert"
      className="flex gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
    >
      <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
      <p>{message}</p>
    </div>
  );
}

export function CheckoutPage() {
  const cart = useCart();
  const addresses = useAddresses();
  const placeOrder = usePlaceOrder();
  const navigate = useNavigate();
  const [chosenAddressId, setChosenAddressId] = useState<number | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('card');
  const [simulatePaymentFailure, setSimulatePaymentFailure] = useState(false);

  // After success the cart is empty; keep this page quiet while it navigates away.
  if (placeOrder.isSuccess) return <p className="text-muted-foreground">Opening your order...</p>;
  if (cart.isPending) return <p className="text-muted-foreground">Loading your cart...</p>;
  if (cart.isError) {
    return (
      <div className="space-y-2">
        <p className="text-destructive">Could not load your cart: {cart.error.message}</p>
        <Button variant="outline" size="sm" onClick={() => void cart.refetch()}>
          Try again
        </Button>
      </div>
    );
  }

  const { items, itemCount, total } = cart.data;

  if (items.length === 0) {
    return (
      <div className="mx-auto mt-12 max-w-md space-y-4 rounded-2xl border bg-card p-8 text-center shadow-xs">
        <h1 className="text-2xl font-semibold">Nothing to check out</h1>
        <p className="text-muted-foreground">Your cart is empty.</p>
        <Button asChild>
          <Link to="/products">Browse products</Link>
        </Button>
      </div>
    );
  }

  const hasUnavailable = items.some((line) => !line.available);
  // Until the customer picks one (or if the pick was deleted meanwhile) the order goes to the
  // default address, which the API lists first.
  const address =
    addresses.data?.find((candidate) => candidate.id === chosenAddressId) ??
    addresses.data?.[0] ??
    null;

  const submit = () => {
    if (!address) return;
    placeOrder.mutate(
      {
        addressId: address.id,
        paymentMethod,
        simulatePaymentFailure: paymentMethod === 'card' && simulatePaymentFailure,
      },
      {
        onSuccess: (order) => navigate(`/orders/${order.id}`, { state: { placed: true } }),
        // A 404 means the address was deleted elsewhere, so show the addresses that remain.
        onError: (error) => {
          if (error instanceof ApiError && error.status === 404) void addresses.refetch();
        },
      },
    );
  };

  return (
    <section className="space-y-4">
      <Link to="/cart" className="text-sm text-muted-foreground hover:text-foreground">
        &larr; Back to cart
      </Link>
      <h1 className="text-2xl font-semibold">Checkout</h1>

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem] lg:items-start">
        <div className="space-y-6">
          <AddressPicker
            addresses={addresses}
            selectedId={address?.id ?? null}
            onSelect={setChosenAddressId}
          />

          <fieldset className="space-y-3 rounded-2xl border bg-card p-4 shadow-xs sm:p-6">
            <legend className="float-left mb-3 text-lg font-semibold">Payment method</legend>
            <div className="clear-both grid gap-3 sm:grid-cols-2">
              {PAYMENT_OPTIONS.map((option) => (
                <label
                  key={option.value}
                  className={cn(
                    'flex cursor-pointer items-center gap-3 rounded-xl border p-4 transition has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50',
                    paymentMethod === option.value
                      ? 'border-primary bg-primary/5'
                      : 'hover:border-primary/40',
                  )}
                >
                  <input
                    type="radio"
                    name="paymentMethod"
                    value={option.value}
                    checked={paymentMethod === option.value}
                    onChange={() => setPaymentMethod(option.value)}
                    className="size-4 accent-primary"
                  />
                  <span className="text-primary">{option.icon}</span>
                  <span>
                    <span className="block font-medium">{option.label}</span>
                    <span className="block text-sm text-muted-foreground">{option.hint}</span>
                  </span>
                </label>
              ))}
            </div>

            {/* The API ignores this switch in production, so it is only offered in development. */}
            {import.meta.env.DEV && paymentMethod === 'card' && (
              <label className="flex items-center gap-2 rounded-lg border border-dashed border-warning/50 bg-warning/5 p-3 text-sm">
                <input
                  type="checkbox"
                  checked={simulatePaymentFailure}
                  onChange={(event) => setSimulatePaymentFailure(event.target.checked)}
                  className="size-4 accent-primary"
                />
                <span>
                  <span className="font-medium">Simulate a declined card (demo).</span>{' '}
                  <span className="text-muted-foreground">
                    The whole order is rolled back: no order, no stock change.
                  </span>
                </span>
              </label>
            )}
          </fieldset>

          <section
            aria-labelledby="review-heading"
            className="rounded-2xl border bg-card p-4 shadow-xs sm:p-6"
          >
            <h2 id="review-heading" className="mb-2 text-lg font-semibold">
              Items ({itemCount})
            </h2>
            <ul className="divide-y">
              {items.map((line) => (
                <li key={line.productId} className="flex flex-wrap items-center gap-x-4 py-3">
                  <div className="min-w-0 flex-1 basis-48">
                    <p className="font-medium">{line.name}</p>
                    <p className="text-sm text-muted-foreground">
                      {line.quantity} × {formatPrice(line.price)}
                    </p>
                    {!line.available && (
                      <p className="text-sm text-destructive">Not available in this quantity</p>
                    )}
                  </div>
                  <span
                    className={cn(
                      'ml-auto font-medium',
                      !line.available && 'text-muted-foreground line-through',
                    )}
                  >
                    {formatPrice(line.lineTotal)}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <aside className="space-y-4 rounded-2xl border bg-card p-4 shadow-xs sm:p-6 lg:sticky lg:top-24">
          <h2 className="text-lg font-semibold">Order summary</h2>
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">Items</span>
            <span>{itemCount}</span>
          </div>
          {address && (
            <div className="flex justify-between gap-4 text-sm">
              <span className="shrink-0 text-muted-foreground">Deliver to</span>
              <span className="truncate" title={`${address.line}, ${address.city}`}>
                {address.line}, {address.city}
              </span>
            </div>
          )}
          <div className="flex items-baseline justify-between border-t pt-3 font-semibold">
            <span>Total</span>
            <span className="text-xl text-price">{formatPrice(total)}</span>
          </div>
          {hasUnavailable ? (
            <p className="text-sm text-destructive">
              Some items are not available.{' '}
              <Link to="/cart" className="font-medium underline">
                Update your cart
              </Link>{' '}
              before placing the order.
            </p>
          ) : (
            placeOrder.error && <CheckoutError error={placeOrder.error} />
          )}
          {addresses.data && !address && (
            <p className="text-sm text-muted-foreground">
              Add a delivery address to place the order.
            </p>
          )}
          <Button
            size="lg"
            className="w-full"
            disabled={hasUnavailable || !address || placeOrder.isPending}
            onClick={submit}
          >
            {placeOrder.isPending ? 'Placing order...' : `Place order · ${formatPrice(total)}`}
          </Button>
        </aside>
      </div>
    </section>
  );
}
