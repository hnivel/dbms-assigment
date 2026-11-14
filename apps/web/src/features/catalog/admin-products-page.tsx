import { idParamSchema, productSearchQuerySchema, type ProductSummary } from '@bk-mart/shared';
import { Plus, Search } from 'lucide-react';
import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { selectClass } from '@/components/field-styles';
import { Pagination } from '@/components/pagination';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatPrice } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useCategories, useProductSearch } from './api';
import { orderCategories } from './category-tree';

const PAGE_SIZE = 20;

/** Passes the list URL along so "Back" on the product page keeps the filters. */
function useListLocation() {
  const location = useLocation();
  return { from: location.pathname + location.search };
}

function ProductLink({ product, children }: { product: ProductSummary; children: ReactNode }) {
  const state = useListLocation();
  return (
    <Link
      to={`/admin/products/${product.id}`}
      state={state}
      className="font-medium hover:text-primary hover:underline"
    >
      {children}
    </Link>
  );
}

function Stock({ stock }: { stock: number }) {
  return (
    <span
      className={cn(
        stock === 0 && 'font-medium text-destructive',
        stock > 0 && stock <= 5 && 'text-warning',
      )}
    >
      {stock}
    </span>
  );
}

function KeywordSearch({
  initialKeyword,
  onSearch,
}: {
  initialKeyword: string;
  onSearch: (keyword: string) => void;
}) {
  const [keyword, setKeyword] = useState(initialKeyword);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSearch(keyword.trim());
  };

  return (
    <form onSubmit={submit} role="search" className="space-y-1.5">
      <Label htmlFor="admin-product-keyword">Name</Label>
      <div className="flex gap-2">
        <Input
          id="admin-product-keyword"
          type="search"
          className="bg-card"
          maxLength={100}
          placeholder="Search by name"
          value={keyword}
          onChange={(event) => setKeyword(event.target.value)}
        />
        <Button type="submit" variant="outline" size="icon" aria-label="Search">
          <Search />
        </Button>
      </div>
    </form>
  );
}

/** The list below comes from the shop's search, which leaves inactive products out. */
function OpenById() {
  const navigate = useNavigate();
  const state = useListLocation();
  const [value, setValue] = useState('');
  const [invalid, setInvalid] = useState(false);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = idParamSchema.safeParse({ id: value.trim().replace(/^#/, '') });
    setInvalid(!parsed.success);
    if (parsed.success) navigate(`/admin/products/${parsed.data.id}`, { state });
  };

  return (
    <form onSubmit={submit} className="space-y-1.5" noValidate>
      <Label htmlFor="admin-product-id">Open by ID</Label>
      <div className="flex gap-2">
        <Input
          id="admin-product-id"
          className="bg-card"
          inputMode="numeric"
          placeholder="e.g. 42"
          aria-invalid={invalid ? true : undefined}
          aria-describedby="admin-product-id-hint"
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
        <Button type="submit" variant="outline">
          Open
        </Button>
      </div>
      <p
        id="admin-product-id-hint"
        className={cn('text-xs', invalid ? 'text-destructive' : 'text-muted-foreground')}
      >
        {invalid ? 'Enter a product number.' : 'The only way to reach an inactive product.'}
      </p>
    </form>
  );
}

export function AdminProductsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const state = useListLocation();
  const categories = useCategories();

  // The URL holds the filters, so Back and shared links keep them.
  const { query, ignoredParams } = useMemo(() => {
    const parsed = productSearchQuerySchema.safeParse({
      q: searchParams.get('q') ?? undefined,
      categoryId: searchParams.get('categoryId') ?? undefined,
      page: searchParams.get('page') ?? undefined,
      pageSize: PAGE_SIZE,
    });
    return parsed.success
      ? { query: parsed.data, ignoredParams: false }
      : { query: productSearchQuerySchema.parse({ pageSize: PAGE_SIZE }), ignoredParams: true };
  }, [searchParams]);

  const products = useProductSearch(query);

  const updateParams = (patch: Record<string, string | undefined>) => {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(patch)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    if (!('page' in patch)) next.delete('page');
    setSearchParams(next);
  };

  const hasFilters = Boolean(query.q || query.categoryId !== undefined);
  const totalPages = products.data ? Math.max(1, Math.ceil(products.data.total / PAGE_SIZE)) : 1;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <h1 className="text-2xl font-semibold">Products</h1>
          {products.data && (
            <p className="text-sm text-muted-foreground">
              {products.data.total} active {products.data.total === 1 ? 'product' : 'products'}
            </p>
          )}
        </div>
        <Button asChild>
          <Link to="/admin/products/new" state={state}>
            <Plus aria-hidden />
            New product
          </Link>
        </Button>
      </div>

      <div className="grid gap-3 rounded-xl border bg-card p-4 shadow-xs sm:grid-cols-2 lg:grid-cols-[repeat(3,minmax(0,1fr))_auto] lg:items-start">
        <KeywordSearch
          key={query.q ?? ''}
          initialKeyword={query.q ?? ''}
          onSearch={(keyword) => updateParams({ q: keyword || undefined })}
        />
        <div className="space-y-1.5">
          <Label htmlFor="admin-product-category">Category</Label>
          <select
            id="admin-product-category"
            className={selectClass}
            value={query.categoryId ?? ''}
            onChange={(event) => updateParams({ categoryId: event.target.value || undefined })}
          >
            <option value="">All categories</option>
            {categories.data &&
              orderCategories(categories.data.items).map(({ category, depth }) => (
                <option key={category.id} value={category.id}>
                  {depth > 0 ? '  ' : ''}
                  {category.name}
                </option>
              ))}
          </select>
        </div>
        <OpenById />
        <Button
          variant="ghost"
          className="lg:mt-5.5"
          disabled={!hasFilters}
          onClick={() => setSearchParams({})}
        >
          Clear filters
        </Button>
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

      {products.data && products.data.items.length === 0 && (
        <div className="rounded-xl border border-dashed bg-card py-12 text-center">
          <p className="font-medium">
            {hasFilters ? 'No active products match these filters.' : 'No active products yet.'}
          </p>
          {query.page > 1 && (
            <Button variant="link" onClick={() => updateParams({ page: undefined })}>
              Go to the first page
            </Button>
          )}
        </div>
      )}

      {products.data && products.data.items.length > 0 && (
        <div className={cn('space-y-4', products.isPlaceholderData && 'opacity-60')}>
          <div className="hidden overflow-hidden rounded-xl border bg-card shadow-xs md:block">
            <table className="w-full text-sm">
              <thead className="bg-muted/60 text-left text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 font-medium">ID</th>
                  <th className="px-4 py-3 font-medium">Name</th>
                  <th className="px-4 py-3 font-medium">Category</th>
                  <th className="px-4 py-3 text-right font-medium">Price</th>
                  <th className="px-4 py-3 text-right font-medium">Stock</th>
                  <th className="px-4 py-3 text-right font-medium">Reviews</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {products.data.items.map((product) => (
                  <tr key={product.id} className="hover:bg-muted/40">
                    <td className="px-4 py-3 text-muted-foreground">#{product.id}</td>
                    <td className="max-w-80 truncate px-4 py-3">
                      <ProductLink product={product}>{product.name}</ProductLink>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{product.categoryName}</td>
                    <td className="px-4 py-3 text-right font-medium">
                      {formatPrice(product.price)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Stock stock={product.stock} />
                    </td>
                    <td className="px-4 py-3 text-right text-muted-foreground">
                      {product.averageRating === null
                        ? 'None'
                        : `${product.averageRating.toFixed(1)} (${product.reviewCount})`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="space-y-3 md:hidden">
            {products.data.items.map((product) => (
              <li key={product.id} className="space-y-1 rounded-xl border bg-card p-4 shadow-xs">
                <ProductLink product={product}>{product.name}</ProductLink>
                <p className="text-sm text-muted-foreground">
                  #{product.id} · {product.categoryName}
                </p>
                <div className="flex items-baseline justify-between text-sm">
                  <span className="font-medium">{formatPrice(product.price)}</span>
                  <span>
                    Stock: <Stock stock={product.stock} />
                  </span>
                </div>
              </li>
            ))}
          </ul>

          <Pagination
            page={query.page}
            totalPages={totalPages}
            onPageChange={(page) => updateParams({ page: String(page) })}
          />
        </div>
      )}
    </section>
  );
}
