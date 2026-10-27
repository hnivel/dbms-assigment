import type { ProductSummary } from '@bk-mart/shared';
import { Link } from 'react-router';
import { Card, CardContent } from '@/components/ui/card';
import { formatPrice } from '@/lib/format';
import { StockLabel } from './stock-label';

export function ProductCard({ product }: { product: ProductSummary }) {
  return (
    <Link
      to={`/products/${product.id}`}
      className="block rounded-xl outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <Card className="h-full transition-shadow hover:shadow-md">
        <CardContent className="flex h-full flex-col gap-1">
          <span className="text-xs text-muted-foreground">{product.categoryName}</span>
          <h2 className="line-clamp-2 font-medium">{product.name}</h2>
          <p className="text-sm text-muted-foreground">
            {product.averageRating === null
              ? 'No reviews yet'
              : `★ ${product.averageRating.toFixed(1)} (${product.reviewCount})`}
          </p>
          <div className="mt-auto flex items-baseline justify-between pt-2">
            <span className="text-lg font-semibold">{formatPrice(product.price)}</span>
            <span className="text-xs">
              <StockLabel stock={product.stock} />
            </span>
          </div>
        </CardContent>
      </Card>
    </Link>
  );
}
