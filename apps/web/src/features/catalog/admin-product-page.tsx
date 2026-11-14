import {
  updateStockSchema,
  type AdminProduct,
  type CreateProductInput,
  type UpdateProductInput,
} from '@bk-mart/shared';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiError } from '@/lib/api-client';
import { NotFoundPage } from '@/pages/not-found-page';
import {
  useAdminProduct,
  useCreateProduct,
  useDeleteProduct,
  useUpdateProduct,
  useUpdateStock,
} from './admin-api';
import { ProductForm } from './admin-product-form';
import { useCategories } from './api';

const PRODUCTS_PATH = '/admin/products';

/** The product list passes its URL along so the way back keeps the filters. */
function BackLink() {
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;
  return (
    <Link
      to={from ?? PRODUCTS_PATH}
      className="text-sm text-muted-foreground hover:text-foreground"
    >
      &larr; Back to products
    </Link>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      className="space-y-3 rounded-2xl border bg-card p-4 shadow-xs sm:p-6"
    >
      <h2 id={headingId} className="text-lg font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

function LoadError({ what, message, retry }: { what: string; message: string; retry: () => void }) {
  return (
    <div className="space-y-2">
      <p className="text-destructive">
        Could not load {what}: {message}
      </p>
      <Button variant="outline" size="sm" onClick={retry}>
        Try again
      </Button>
    </div>
  );
}

export function AdminNewProductPage() {
  const navigate = useNavigate();
  const categories = useCategories();
  const create = useCreateProduct();

  return (
    <article className="max-w-2xl space-y-6">
      <BackLink />
      <h1 className="text-2xl font-semibold">New product</h1>

      {categories.isPending && <p className="text-muted-foreground">Loading...</p>}
      {categories.isError && (
        <LoadError
          what="categories"
          message={categories.error.message}
          retry={() => void categories.refetch()}
        />
      )}
      {categories.data && (
        <Panel title="Details">
          <ProductForm
            categories={categories.data.items}
            submitLabel="Create product"
            isPending={create.isPending}
            error={create.error?.message}
            onSubmit={(values) =>
              create.mutate(values, {
                onSuccess: (product) => {
                  toast.success(`Created "${product.name}"`);
                  navigate(`${PRODUCTS_PATH}/${product.id}`, { replace: true });
                },
              })
            }
          />
        </Panel>
      )}
    </article>
  );
}

function DetailsPanel({ product }: { product: AdminProduct }) {
  const categories = useCategories();
  const update = useUpdateProduct(product.id);

  const save = (values: CreateProductInput) => {
    // Only what changed is sent, so two admins editing different fields do not undo each other.
    const input: UpdateProductInput = {};
    if (values.name !== product.name) input.name = values.name;
    if (values.categoryId !== product.categoryId) input.categoryId = values.categoryId;
    if (values.description !== product.description) input.description = values.description;
    if (values.price !== product.price) input.price = values.price;
    if (values.isActive !== product.isActive) input.isActive = values.isActive;
    if (Object.keys(input).length === 0) {
      toast.info('Nothing has changed.');
      return;
    }
    update.mutate(input, { onSuccess: () => toast.success('Product saved') });
  };

  return (
    <Panel title="Details">
      {categories.isPending && <p className="text-muted-foreground">Loading...</p>}
      {categories.isError && (
        <LoadError
          what="categories"
          message={categories.error.message}
          retry={() => void categories.refetch()}
        />
      )}
      {categories.data && (
        <ProductForm
          categories={categories.data.items}
          initial={product}
          submitLabel="Save changes"
          isPending={update.isPending}
          error={update.error?.message}
          onSubmit={save}
        />
      )}
    </Panel>
  );
}

function StockPanel({ product }: { product: AdminProduct }) {
  const inputId = useId();
  const update = useUpdateStock(product.id);
  const [value, setValue] = useState(String(product.stock));
  const [error, setError] = useState<string | null>(null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = updateStockSchema.safeParse({
      stock: value.trim() === '' ? Number.NaN : Number(value),
    });
    if (!parsed.success) {
      setError('Enter a whole number, 0 or more.');
      return;
    }
    setError(null);
    update.mutate(parsed.data.stock, {
      onSuccess: (saved) => toast.success(`Stock set to ${saved.stock}`),
      onError: (failure) => setError(failure.message),
    });
  };

  return (
    <Panel title="Stock">
      <p className="text-sm text-muted-foreground">
        {product.stock} in stock now. Orders placed in the meantime change this number, so set the
        count you have just made.
      </p>
      <form onSubmit={submit} className="space-y-2" noValidate>
        <Label htmlFor={inputId}>Units in stock</Label>
        <div className="flex gap-2">
          <Input
            id={inputId}
            type="number"
            min={0}
            step={1}
            inputMode="numeric"
            aria-invalid={error ? true : undefined}
            value={value}
            onChange={(event) => setValue(event.target.value)}
          />
          <Button type="submit" variant="outline" disabled={update.isPending}>
            {update.isPending ? 'Saving...' : 'Set stock'}
          </Button>
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
      </form>
    </Panel>
  );
}

function DeletePanel({ product }: { product: AdminProduct }) {
  const navigate = useNavigate();
  const remove = useDeleteProduct();

  const confirmAndDelete = () => {
    if (!window.confirm(`Delete "${product.name}" for good? Its reviews are deleted with it.`)) {
      return;
    }
    remove.mutate(product.id, {
      onSuccess: () => {
        toast.success(`Deleted "${product.name}"`);
        navigate(PRODUCTS_PATH, { replace: true });
      },
    });
  };

  const sold = remove.error instanceof ApiError && remove.error.status === 409;

  return (
    <Panel title="Delete">
      <p className="text-sm text-muted-foreground">
        A product that has been ordered or put in a flash sale cannot be deleted; make it inactive
        instead.
      </p>
      <Button
        variant="outline"
        className="w-full border-destructive/40 text-destructive hover:bg-destructive/5 hover:text-destructive"
        disabled={remove.isPending}
        onClick={confirmAndDelete}
      >
        {remove.isPending ? 'Deleting...' : 'Delete product'}
      </Button>
      {remove.error && (
        <p className="text-sm text-destructive">
          {sold
            ? 'Orders or a flash sale use this product. Untick "Active" to take it out of the shop.'
            : remove.error.message}
        </p>
      )}
    </Panel>
  );
}

export function AdminProductPage() {
  const params = useParams();
  const id = Number(params.id);
  const product = useAdminProduct(id);

  if (!Number.isInteger(id) || id < 1) return <NotFoundPage />;
  if (product.isPending) return <p className="text-muted-foreground">Loading product...</p>;
  if (product.isError) {
    if (product.error instanceof ApiError && product.error.status === 404) {
      return (
        <div className="space-y-3">
          <BackLink />
          <p className="font-medium">There is no product #{id}.</p>
        </div>
      );
    }
    return (
      <LoadError
        what="the product"
        message={product.error.message}
        retry={() => void product.refetch()}
      />
    );
  }

  const data = product.data;
  return (
    <article className="space-y-6">
      <BackLink />
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold">{data.name}</h1>
          {!data.isActive && (
            <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
              Inactive
            </span>
          )}
        </div>
        <p className="text-sm text-muted-foreground">
          Product #{data.id}
          {data.isActive && (
            <>
              {' · '}
              <Link to={`/products/${data.id}`} className="text-primary hover:underline">
                View in the shop
              </Link>
            </>
          )}
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem] lg:items-start">
        <DetailsPanel product={data} />
        <div className="space-y-6">
          {/* Re-mounted when the stock changes, so the field shows what the server holds. */}
          <StockPanel key={data.stock} product={data} />
          <DeletePanel product={data} />
        </div>
      </div>
    </article>
  );
}
