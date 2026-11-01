import { MAX_CART_LINE_QUANTITY, type CartLine } from '@bk-mart/shared';
import { ShoppingCart, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatPrice } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useCart, useClearCart, useRemoveCartItem, useUpdateCartItem } from './api';
import { QuantityInput } from './quantity-input';

/** The API marks a line unavailable when stock is short or the product was taken off sale. */
const isOffSale = (line: CartLine) => !line.available && line.stock >= line.quantity;

/** Why a line is left out of the total, or null when it can be bought. */
function unavailableReason(line: CartLine) {
  if (line.available) return null;
  if (isOffSale(line)) return 'No longer for sale';
  if (line.stock <= 0) return 'Out of stock';
  return `Only ${line.stock} left, lower the quantity`;
}

function CartLineRow({ line }: { line: CartLine }) {
  const update = useUpdateCartItem();
  const remove = useRemoveCartItem();
  // Bumped after a refused change so the quantity box drops what was typed.
  const [resetCount, setResetCount] = useState(0);

  const reason = unavailableReason(line);
  const maxQuantity = Math.min(line.stock, MAX_CART_LINE_QUANTITY);
  // A product taken off sale cannot be changed, only removed.
  const canChangeQuantity = maxQuantity > 0 && !isOffSale(line);
  const busy = update.isPending || remove.isPending;

  const changeQuantity = (quantity: number) =>
    update.mutate(
      { productId: line.productId, quantity },
      {
        onError: (error) => {
          setResetCount((count) => count + 1);
          toast.error(error.message);
        },
      },
    );

  const removeLine = () =>
    remove.mutate(line.productId, {
      onSuccess: () => toast.success(`Removed ${line.name}`),
      onError: (error) => toast.error(error.message),
    });

  return (
    <li className={cn('flex flex-wrap items-center gap-4 py-4', busy && 'opacity-60')}>
      <div className="min-w-0 flex-1 basis-48 space-y-1">
        <Link
          to={`/products/${line.productId}`}
          className="font-medium hover:text-primary hover:underline"
        >
          {line.name}
        </Link>
        <p className="text-sm text-muted-foreground">{formatPrice(line.price)} each</p>
        {reason && <p className="text-sm text-destructive">{reason}</p>}
      </div>
      <QuantityInput
        key={`${line.quantity}:${resetCount}`}
        value={line.quantity}
        max={Math.max(maxQuantity, 1)}
        label={`Quantity of ${line.name}`}
        disabled={busy || !canChangeQuantity}
        onCommit={changeQuantity}
      />
      <span
        className={cn(
          // ml-auto keeps the total on the right when the row wraps on narrow screens.
          'ml-auto w-32 text-right font-medium',
          reason && 'text-muted-foreground line-through',
        )}
      >
        {formatPrice(line.lineTotal)}
      </span>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Remove ${line.name}`}
        disabled={busy}
        onClick={removeLine}
      >
        <Trash2 />
      </Button>
    </li>
  );
}

export function CartPage() {
  const cart = useCart();
  const clear = useClearCart();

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
        <span className="mx-auto flex size-16 items-center justify-center rounded-full bg-secondary">
          <ShoppingCart aria-hidden className="size-8 text-primary" />
        </span>
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold">Your cart is empty</h1>
          <p className="text-muted-foreground">Find something you like and add it here.</p>
        </div>
        <Button asChild>
          <Link to="/products">Browse products</Link>
        </Button>
      </div>
    );
  }

  const hasUnavailable = items.some((line) => !line.available);

  const clearCart = () => {
    if (!window.confirm('Remove every item from your cart?')) return;
    clear.mutate(undefined, {
      onSuccess: () => toast.success('Cart cleared'),
      onError: (error) => toast.error(error.message),
    });
  };

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">Your cart</h1>
        <Button variant="outline" size="sm" disabled={clear.isPending} onClick={clearCart}>
          Clear cart
        </Button>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_18rem] lg:items-start">
        <ul className="divide-y rounded-xl border bg-card px-4 shadow-xs">
          {items.map((line) => (
            <CartLineRow key={line.productId} line={line} />
          ))}
        </ul>

        <Card>
          <CardHeader>
            <CardTitle>Summary</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">Items</span>
              <span>{itemCount}</span>
            </div>
            <div className="flex items-baseline justify-between font-semibold">
              <span>Total</span>
              <span className="text-xl text-price">{formatPrice(total)}</span>
            </div>
            {hasUnavailable && (
              <p className="text-sm text-destructive">
                Unavailable items are not counted in the total. Update or remove them to check out.
              </p>
            )}
            {hasUnavailable ? (
              <Button size="lg" className="w-full" disabled>
                Proceed to checkout
              </Button>
            ) : (
              <Button size="lg" className="w-full" asChild>
                <Link to="/checkout">Proceed to checkout</Link>
              </Button>
            )}
            <p className="text-xs text-muted-foreground">
              Your cart is kept for 7 days after your last change.
            </p>
          </CardContent>
        </Card>
      </div>
    </section>
  );
}
