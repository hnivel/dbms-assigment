import { createFlashSaleSchema, idParamSchema } from '@bk-mart/shared';
import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { FormField } from '@/components/form-field';
import { Button } from '@/components/ui/button';
import { useAdminProduct } from '@/features/catalog/admin-api';
import { ApiError } from '@/lib/api-client';
import { formatDateTime, formatPrice } from '@/lib/format';
import { useActiveFlashSales, useCreateFlashSale } from './api';
import { Countdown } from './countdown';

const cardClass = 'rounded-2xl border bg-card p-4 shadow-xs sm:p-6';

/** Value for an `<input type="datetime-local">`: local time without seconds. */
function toLocalInput(date: Date) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

/** The API wants an ISO time with an offset; an unfilled or impossible input becomes ''. */
function toIso(localValue: string) {
  const time = Date.parse(localValue);
  return Number.isNaN(time) ? '' : new Date(time).toISOString();
}

const FIELD_ERRORS = {
  productId: 'Enter a product number.',
  quantity: 'Enter 1 to 10,000 units.',
  price: 'Enter a price of 0 or more.',
  startsAt: 'Choose when the sale starts.',
  endsAt: 'The end must be after the start.',
} as const;
type Field = keyof typeof FIELD_ERRORS;

/** Shows which product the number belongs to before the sale is created. */
function ProductPreview({ value }: { value: string }) {
  const parsed = idParamSchema.safeParse({ id: value.trim() });
  const product = useAdminProduct(parsed.success ? parsed.data.id : 0, {
    enabled: parsed.success,
  });

  if (!parsed.success) {
    return (
      <p className="text-xs text-muted-foreground">
        The number shown in the{' '}
        <Link to="/admin/products" className="text-primary hover:underline">
          product list
        </Link>
        .
      </p>
    );
  }
  if (product.isPending) return <p className="text-xs text-muted-foreground">Looking it up...</p>;
  if (product.isError) {
    return (
      <p className="text-xs text-destructive">
        {product.error instanceof ApiError && product.error.status === 404
          ? `There is no product #${parsed.data.id}.`
          : product.error.message}
      </p>
    );
  }
  const { name, price, stock, isActive } = product.data;
  return (
    <p className="text-xs text-muted-foreground">
      <span className="font-medium text-foreground">{name}</span> · {formatPrice(price)} · {stock}{' '}
      in stock
      {!isActive && <span className="text-destructive"> · inactive, it cannot go on sale</span>}
    </p>
  );
}

function NewFlashSale() {
  const [searchParams] = useSearchParams();
  const create = useCreateFlashSale();
  const [values, setValues] = useState(() => {
    const now = new Date();
    return {
      productId: searchParams.get('productId') ?? '',
      quantity: '',
      price: '',
      startsAt: toLocalInput(now),
      endsAt: toLocalInput(new Date(now.getTime() + 3_600_000)),
    };
  });
  const [invalid, setInvalid] = useState<Set<Field>>(new Set());

  const field = (name: Field) => ({
    value: values[name],
    error: invalid.has(name) ? FIELD_ERRORS[name] : undefined,
    onChange: (event: { target: { value: string } }) =>
      setValues((current) => ({ ...current, [name]: event.target.value })),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const number = (text: string) => (text.trim() === '' ? Number.NaN : Number(text));
    const parsed = createFlashSaleSchema.safeParse({
      productId: number(values.productId),
      quantity: number(values.quantity),
      price: number(values.price),
      startsAt: toIso(values.startsAt),
      endsAt: toIso(values.endsAt),
    });
    if (!parsed.success) {
      setInvalid(new Set(parsed.error.issues.map((issue) => issue.path[0] as Field)));
      return;
    }
    setInvalid(new Set());
    create.mutate(parsed.data, {
      onSuccess: (sale) => {
        const later = Date.parse(sale.startsAt) > Date.now();
        toast.success(
          later
            ? `Flash sale for "${sale.productName}" starts ${formatDateTime(sale.startsAt)}`
            : `Flash sale for "${sale.productName}" is running`,
        );
        setValues((current) => ({ ...current, quantity: '', price: '' }));
      },
    });
  };

  const apiError =
    create.error instanceof ApiError && create.error.status === 404
      ? 'There is no active product with this number.'
      : create.error?.message;

  return (
    <section aria-labelledby="new-sale-heading" className={`space-y-4 ${cardClass}`}>
      <h2 id="new-sale-heading" className="text-lg font-semibold">
        New flash sale
      </h2>
      <form onSubmit={submit} className="space-y-3" noValidate>
        <div className="space-y-1">
          <FormField label="Product number" inputMode="numeric" {...field('productId')} />
          <ProductPreview value={values.productId} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField
            label="Units on sale"
            type="number"
            min={1}
            step={1}
            inputMode="numeric"
            {...field('quantity')}
          />
          <FormField
            label="Sale price (VND)"
            type="number"
            min={0}
            step="any"
            inputMode="decimal"
            {...field('price')}
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="Starts" type="datetime-local" {...field('startsAt')} />
          <FormField label="Ends" type="datetime-local" {...field('endsAt')} />
        </div>
        <p className="text-xs text-muted-foreground">
          The units must be in stock and not already promised to another sale of this product at the
          same time.
        </p>
        {apiError && <p className="text-sm text-destructive">{apiError}</p>}
        <Button type="submit" disabled={create.isPending}>
          {create.isPending ? 'Creating...' : 'Create flash sale'}
        </Button>
      </form>
    </section>
  );
}

function RunningSales() {
  const sales = useActiveFlashSales();

  return (
    <section aria-labelledby="running-heading" className={`space-y-4 ${cardClass}`}>
      <div className="space-y-1">
        <h2 id="running-heading" className="text-lg font-semibold">
          Running now
        </h2>
        <p className="text-sm text-muted-foreground">
          Refreshed every few seconds. Sales that have not started yet or have ended are not listed.
        </p>
      </div>

      {sales.isPending && <p className="text-muted-foreground">Loading flash sales...</p>}

      {sales.isError && (
        <div className="space-y-2">
          <p className="text-destructive">Could not load flash sales: {sales.error.message}</p>
          <Button variant="outline" size="sm" onClick={() => void sales.refetch()}>
            Try again
          </Button>
        </div>
      )}

      {sales.data && sales.data.length === 0 && (
        <p className="rounded-xl border border-dashed py-8 text-center text-muted-foreground">
          No flash sale is running.
        </p>
      )}

      {sales.data && sales.data.length > 0 && (
        <div className="-mx-3 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">Product</th>
                <th className="px-3 py-2 text-right font-medium">Sale price</th>
                <th className="px-3 py-2 text-right font-medium">Left</th>
                <th className="px-3 py-2 text-right font-medium">Ends in</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {sales.data.map((sale) => (
                <tr key={sale.id}>
                  <td className="px-3 py-2">
                    <Link
                      to={`/admin/products/${sale.productId}`}
                      className="font-medium hover:text-primary hover:underline"
                    >
                      {sale.productName}
                    </Link>
                    <span className="block text-xs text-muted-foreground">
                      Sale #{sale.id} · until {formatDateTime(sale.endsAt)}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">
                    {formatPrice(sale.price)}
                  </td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">
                    {sale.remaining} / {sale.quantity}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <Countdown endsAt={sale.endsAt} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function AdminFlashSalesPage() {
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Flash sales</h1>
      <div className="grid gap-6 lg:grid-cols-[24rem_1fr] lg:items-start">
        <NewFlashSale />
        <RunningSales />
      </div>
    </div>
  );
}
