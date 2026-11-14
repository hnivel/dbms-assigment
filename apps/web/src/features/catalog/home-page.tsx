import type { BestSeller } from '@bk-mart/shared';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle } from '@/components/ui/card';
import { FlashSalesSection } from '@/features/flash-sales/flash-sales-section';
import { formatPrice } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useBestSellers, useCategories } from './api';
import { CategoryIcon } from './category-icon';
import { StockLabel } from './stock-label';

function Hero() {
  return (
    <section className="overflow-hidden rounded-2xl bg-linear-to-br from-primary to-[oklch(0.62_0.15_235)] px-6 py-10 text-primary-foreground sm:px-10">
      <div className="max-w-xl space-y-3">
        <h1 className="text-3xl font-bold sm:text-4xl">Electronics you will love</h1>
        <p className="text-primary-foreground/90">
          Phones, laptops, headphones and chargers. Compare ratings and reviews, check the stock and
          order in a few clicks.
        </p>
        <Button size="lg" variant="secondary" asChild>
          <Link to="/products">Shop all products</Link>
        </Button>
      </div>
    </section>
  );
}

const unitsFormat = new Intl.NumberFormat('vi-VN');

function BestSellerCard({ product, rank }: { product: BestSeller; rank: number }) {
  return (
    <Link
      to={`/products/${product.productId}`}
      className="group block h-full rounded-xl outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <Card className="h-full gap-2 px-4 py-4 transition group-hover:-translate-y-0.5 group-hover:border-primary/40 group-hover:shadow-md">
        <div className="flex items-center justify-between gap-2">
          <span
            className={cn(
              'flex size-8 items-center justify-center rounded-full text-sm font-bold',
              rank <= 3 ? 'bg-rating text-foreground' : 'bg-secondary text-secondary-foreground',
            )}
          >
            <span className="sr-only">Rank </span>
            {rank}
          </span>
          <span className="text-xs text-muted-foreground">
            {unitsFormat.format(product.unitsSold)} sold
          </span>
        </div>
        <h3 className="line-clamp-2 font-medium group-hover:text-primary">{product.name}</h3>
        <div className="mt-auto flex flex-wrap items-baseline justify-between gap-x-2 pt-1">
          <span className="font-semibold text-price">{formatPrice(product.price)}</span>
          <span className="text-xs">
            <StockLabel stock={product.stock} />
          </span>
        </div>
      </Card>
    </Link>
  );
}

function BestSellers() {
  const bestSellers = useBestSellers();

  return (
    <section className="space-y-4" aria-labelledby="best-sellers-heading">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="best-sellers-heading" className="text-xl font-semibold">
          Best sellers
        </h2>
        <p className="text-sm text-muted-foreground">
          Ranked by units sold, updated at every order
        </p>
      </div>
      {bestSellers.isPending && <p className="text-muted-foreground">Loading best sellers...</p>}
      {bestSellers.isError && (
        <div className="space-y-2">
          <p className="text-destructive">
            Could not load best sellers: {bestSellers.error.message}
          </p>
          <Button variant="outline" size="sm" onClick={() => void bestSellers.refetch()}>
            Try again
          </Button>
        </div>
      )}
      {bestSellers.data && bestSellers.data.length === 0 && (
        <p className="rounded-xl border border-dashed bg-card py-8 text-center text-muted-foreground">
          Nothing has been sold yet.
        </p>
      )}
      {bestSellers.data && bestSellers.data.length > 0 && (
        <ol className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          {bestSellers.data.map((product, index) => (
            <li key={product.productId}>
              <BestSellerCard product={product} rank={index + 1} />
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export function HomePage() {
  const categories = useCategories();

  return (
    <div className="space-y-8">
      <Hero />
      <FlashSalesSection />
      <BestSellers />
      <section className="space-y-4">
        <h2 className="text-xl font-semibold">Shop by category</h2>
        {categories.isPending && <p className="text-muted-foreground">Loading categories...</p>}
        {categories.isError && (
          <p className="text-destructive">Could not load categories: {categories.error.message}</p>
        )}
        {categories.data && (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
            {categories.data.items.map((category) => (
              <Link
                key={category.id}
                to={`/products?categoryId=${category.id}`}
                className="group rounded-xl outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <Card className="h-full transition group-hover:-translate-y-0.5 group-hover:border-primary/40 group-hover:shadow-md">
                  <CardHeader className="items-center gap-3 text-center">
                    <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-secondary">
                      <CategoryIcon name={category.name} className="size-7" />
                    </span>
                    <CardTitle className="text-base group-hover:text-primary">
                      {category.name}
                    </CardTitle>
                  </CardHeader>
                </Card>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
