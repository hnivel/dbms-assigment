import { Link, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { AddToCart } from '@/features/cart/add-to-cart';
import { ApiError } from '@/lib/api-client';
import { formatPrice } from '@/lib/format';
import { ReviewsSection } from '@/features/reviews/reviews-section';
import { NotFoundPage } from '@/pages/not-found-page';
import { useProduct } from './api';
import { StockLabel } from './stock-label';

export function ProductDetailPage() {
  const params = useParams();
  const id = Number(params.id);
  const product = useProduct(id);

  if (!Number.isInteger(id) || id < 1) return <NotFoundPage />;
  if (product.isPending) return <p className="text-muted-foreground">Loading product...</p>;
  if (product.isError) {
    if (product.error instanceof ApiError && product.error.status === 404) {
      return <NotFoundPage />;
    }
    return (
      <div className="space-y-2">
        <p className="text-destructive">Could not load this product: {product.error.message}</p>
        <Button variant="outline" size="sm" onClick={() => void product.refetch()}>
          Try again
        </Button>
      </div>
    );
  }

  const { data } = product;

  return (
    <article className="space-y-6">
      <Link to="/products" className="text-sm text-muted-foreground hover:text-foreground">
        &larr; Back to products
      </Link>

      <header className="space-y-3">
        <Link
          to={`/products?categoryId=${data.categoryId}`}
          className="text-sm text-muted-foreground underline-offset-4 hover:underline"
        >
          {data.categoryName}
        </Link>
        <h1 className="text-3xl font-semibold">{data.name}</h1>
        <p className="text-muted-foreground">
          {data.averageRating === null
            ? 'No reviews yet'
            : `★ ${data.averageRating.toFixed(1)} (${data.reviewCount} ${data.reviewCount === 1 ? 'review' : 'reviews'})`}
        </p>
        <div className="flex items-baseline gap-4">
          <span className="text-2xl font-semibold">{formatPrice(data.price)}</span>
          <StockLabel stock={data.stock} />
        </div>
        <AddToCart product={data} />
      </header>

      {data.description && (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold">Description</h2>
          <p className="whitespace-pre-line text-muted-foreground">{data.description}</p>
        </section>
      )}

      <ReviewsSection productId={data.id} />
    </article>
  );
}
