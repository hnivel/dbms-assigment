import type { ProductSummary } from '@bk-mart/shared';
import { Link } from 'react-router';
import { Card, CardContent } from '@/components/ui/card';
import { formatPrice } from '@/lib/format';
import { CategoryIcon } from './category-icon';
import { StockLabel } from './stock-label';

export function ProductCard({ product }: { product: ProductSummary }) {
  return (
    <Link
      to={`/products/${product.id}`}
      className="group block rounded-xl outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <Card className="h-full gap-0 overflow-hidden py-0 transition group-hover:-translate-y-0.5 group-hover:border-primary/40 group-hover:shadow-md">
        <div className="flex h-24 items-center justify-center bg-secondary sm:h-32">
          <CategoryIcon
            name={product.categoryName}
            className="size-10 opacity-80 sm:size-12 transition-transform group-hover:scale-110"
          />
        </div>
        <CardContent className="flex flex-1 flex-col gap-1 px-3 py-3 sm:px-6 sm:py-4">
          <span className="text-xs text-muted-foreground">{product.categoryName}</span>
          <h2 className="line-clamp-2 font-medium group-hover:text-primary">{product.name}</h2>
          <p className="text-sm text-muted-foreground">
            {product.averageRating === null ? (
              'No reviews yet'
            ) : (
              <>
                <span className="text-rating">★</span> {product.averageRating.toFixed(1)} (
                {product.reviewCount})
              </>
            )}
          </p>
          <div className="mt-auto flex flex-wrap items-baseline justify-between gap-x-2 pt-2">
            <span className="font-semibold text-price sm:text-lg">
              {formatPrice(product.price)}
            </span>
            <span className="text-xs">
              <StockLabel stock={product.stock} />
            </span>
          </div>
        </CardContent>
      </Card>
    </Link>
  );
}
