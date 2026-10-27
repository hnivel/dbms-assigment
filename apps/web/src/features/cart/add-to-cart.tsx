import { MAX_CART_LINE_QUANTITY, type ProductDetail } from '@bk-mart/shared';
import { useState } from 'react';
import { Link, useLocation } from 'react-router';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useCurrentUser } from '@/features/auth/api';
import { useAddToCart } from './api';

export function AddToCart({ product }: { product: ProductDetail }) {
  const { data: user, isPending } = useCurrentUser();
  const location = useLocation();
  const addToCart = useAddToCart();
  const [quantity, setQuantity] = useState(1);

  const maxQuantity = Math.min(product.stock, MAX_CART_LINE_QUANTITY);

  if (product.stock <= 0) {
    return <Button disabled>Out of stock</Button>;
  }

  // Wait for the session check so a logged-in customer never sees the login button flash.
  if (isPending) return <Button disabled>Add to cart</Button>;

  if (!user) {
    return (
      <Button asChild>
        <Link to="/login" state={{ from: location.pathname }}>
          Log in to buy
        </Link>
      </Button>
    );
  }

  const add = () =>
    addToCart.mutate(
      { productId: product.id, quantity },
      {
        onSuccess: (cart) => toast.success(`Added to cart (${cart.itemCount} items in your cart)`),
        onError: (error) => toast.error(error.message),
      },
    );

  return (
    <div className="flex items-center gap-3">
      <Input
        type="number"
        min={1}
        max={maxQuantity}
        value={quantity}
        aria-label="Quantity"
        className="w-20"
        onChange={(event) => {
          const next = Math.trunc(Number(event.target.value));
          setQuantity(Number.isFinite(next) ? Math.min(Math.max(next, 1), maxQuantity) : 1);
        }}
      />
      <Button onClick={add} disabled={addToCart.isPending}>
        {addToCart.isPending ? 'Adding...' : 'Add to cart'}
      </Button>
    </div>
  );
}
