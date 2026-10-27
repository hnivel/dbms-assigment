import { productSearchQuerySchema, type Category, type ProductSort } from '@bk-mart/shared';
import { useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { useCategories, useProductSearch } from './api';
import { ProductCard } from './product-card';

const SORT_LABELS: Record<ProductSort, string> = {
  newest: 'Newest',
  price_asc: 'Price: low to high',
  price_desc: 'Price: high to low',
  rating: 'Top rated',
};

const selectClass =
  'h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 dark:bg-input/30';

type ParamPatch = Record<string, string | undefined>;

/** Top-level categories first, each followed by its children. */
function orderCategories(categories: Category[]) {
  return categories
    .filter((category) => category.parentId === null)
    .flatMap((parent) => [
      { category: parent, depth: 0 },
      ...categories
        .filter((category) => category.parentId === parent.id)
        .map((category) => ({ category, depth: 1 })),
    ]);
}

function PriceRange({
  minPrice,
  maxPrice,
  onApply,
}: {
  minPrice?: number;
  maxPrice?: number;
  onApply: (min: string, max: string) => string | null;
}) {
  const [min, setMin] = useState(minPrice?.toString() ?? '');
  const [max, setMax] = useState(maxPrice?.toString() ?? '');
  const [error, setError] = useState<string | null>(null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setError(onApply(min.trim(), max.trim()));
  };

  return (
    <form onSubmit={submit} className="space-y-1.5" noValidate>
      <Label htmlFor="min-price">Price (VND)</Label>
      <div className="flex items-center gap-2">
        <Input
          id="min-price"
          type="number"
          min={0}
          inputMode="numeric"
          placeholder="From"
          aria-label="Minimum price"
          value={min}
          onChange={(event) => setMin(event.target.value)}
        />
        <Input
          type="number"
          min={0}
          inputMode="numeric"
          placeholder="To"
          aria-label="Maximum price"
          value={max}
          onChange={(event) => setMax(event.target.value)}
        />
        <Button type="submit" variant="outline" size="sm">
          Apply
        </Button>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
    </form>
  );
}

export function ProductsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const categories = useCategories();

  // The URL is the single source of truth, so results can be shared and Back works.
  const { query, ignoredParams } = useMemo(() => {
    const parsed = productSearchQuerySchema.safeParse(Object.fromEntries(searchParams));
    return parsed.success
      ? { query: parsed.data, ignoredParams: false }
      : { query: productSearchQuerySchema.parse({}), ignoredParams: true };
  }, [searchParams]);

  const products = useProductSearch(query);

  const updateParams = (patch: ParamPatch, { keepPage = false } = {}) => {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(patch)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    if (!keepPage) next.delete('page');
    setSearchParams(next);
  };

  /** Returns an error message instead of applying a range the API would reject. */
  const applyPriceRange = (min: string, max: string) => {
    const candidate = productSearchQuerySchema.safeParse({
      minPrice: min || undefined,
      maxPrice: max || undefined,
    });
    if (!candidate.success) {
      return candidate.error.issues[0]?.message ?? 'Enter a valid price range';
    }
    updateParams({ minPrice: min || undefined, maxPrice: max || undefined });
    return null;
  };

  const hasFilters = Boolean(
    query.q ||
    query.categoryId !== undefined ||
    query.minPrice !== undefined ||
    query.maxPrice !== undefined ||
    query.inStock,
  );
  const totalPages = products.data
    ? Math.max(1, Math.ceil(products.data.total / query.pageSize))
    : 1;

  return (
    <div className="grid gap-6 md:grid-cols-[220px_1fr]">
      <aside className="space-y-4" aria-label="Filters">
        <div className="space-y-1.5">
          <Label htmlFor="category">Category</Label>
          <select
            id="category"
            className={selectClass}
            value={query.categoryId ?? ''}
            disabled={categories.isPending}
            onChange={(event) => updateParams({ categoryId: event.target.value || undefined })}
          >
            <option value="">All categories</option>
            {categories.data &&
              orderCategories(categories.data.items).map(({ category, depth }) => (
                <option key={category.id} value={category.id}>
                  {depth > 0 ? '  ' : ''}
                  {category.name}
                </option>
              ))}
          </select>
        </div>

        <PriceRange
          key={`${query.minPrice ?? ''}-${query.maxPrice ?? ''}`}
          minPrice={query.minPrice}
          maxPrice={query.maxPrice}
          onApply={applyPriceRange}
        />

        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4"
            checked={query.inStock}
            onChange={(event) =>
              updateParams({ inStock: event.target.checked ? 'true' : undefined })
            }
          />
          In stock only
        </label>

        {hasFilters && (
          <Button variant="ghost" size="sm" onClick={() => setSearchParams({})}>
            Clear all filters
          </Button>
        )}
      </aside>

      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-semibold">
            {query.q ? `Results for "${query.q}"` : 'All products'}
          </h1>
          <div className="flex items-center gap-2">
            <Label htmlFor="sort" className="text-sm text-muted-foreground">
              Sort by
            </Label>
            <select
              id="sort"
              className={cn(selectClass, 'w-auto')}
              value={query.sort}
              onChange={(event) => updateParams({ sort: event.target.value })}
            >
              {(Object.keys(SORT_LABELS) as ProductSort[]).map((sort) => (
                <option key={sort} value={sort}>
                  {SORT_LABELS[sort]}
                </option>
              ))}
            </select>
          </div>
        </div>

        {ignoredParams && (
          <p className="text-sm text-muted-foreground">
            Some filters in this link were not valid and have been ignored.
          </p>
        )}

        {products.isPending && <p className="text-muted-foreground">Loading products...</p>}

        {products.isError && (
          <div className="space-y-2">
            <p className="text-destructive">Could not load products: {products.error.message}</p>
            <Button variant="outline" size="sm" onClick={() => void products.refetch()}>
              Try again
            </Button>
          </div>
        )}

        {products.data && (
          <>
            <p className="text-sm text-muted-foreground">
              {products.data.total} {products.data.total === 1 ? 'product' : 'products'}
            </p>

            {products.data.items.length === 0 ? (
              <div className="rounded-xl border border-dashed py-12 text-center">
                <p className="font-medium">No products match your search.</p>
                <p className="text-sm text-muted-foreground">
                  Try a different keyword or remove some filters.
                </p>
              </div>
            ) : (
              <div
                className={cn(
                  'grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3',
                  products.isPlaceholderData && 'opacity-60',
                )}
              >
                {products.data.items.map((product) => (
                  <ProductCard key={product.id} product={product} />
                ))}
              </div>
            )}

            {totalPages > 1 && (
              <nav className="flex items-center justify-center gap-3" aria-label="Pagination">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={query.page <= 1}
                  onClick={() => updateParams({ page: String(query.page - 1) }, { keepPage: true })}
                >
                  Previous
                </Button>
                <span className="text-sm text-muted-foreground">
                  Page {query.page} of {totalPages}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={query.page >= totalPages}
                  onClick={() => updateParams({ page: String(query.page + 1) }, { keepPage: true })}
                >
                  Next
                </Button>
              </nav>
            )}
          </>
        )}
      </section>
    </div>
  );
}
