import { statsRangeQuerySchema, type CategoryRevenue, type DailyRevenue } from '@bk-mart/shared';
import type { UseQueryResult } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { useId, useMemo, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatDate, formatPrice } from '@/lib/format';
import { cn } from '@/lib/utils';
import {
  TOP_LIMIT,
  useRebuildBestSellers,
  useRevenueStats,
  useTopCustomers,
  useTopProducts,
  type StatsRange,
} from './api';
import { RevenueChart } from './revenue-chart';

const cardClass = 'rounded-2xl border bg-card p-4 shadow-xs sm:p-6';
const numberFormat = new Intl.NumberFormat('vi-VN');
const DAY_MS = 86_400_000;

/** The API returns only days that had orders; the chart needs every day of the range. */
function fillDays(from: string, to: string, perDay: DailyRevenue[]): DailyRevenue[] {
  const byDay = new Map(perDay.map((day) => [day.day, day]));
  const days: DailyRevenue[] = [];
  for (let time = Date.parse(from); time <= Date.parse(to); time += DAY_MS) {
    const day = new Date(time).toISOString().slice(0, 10);
    days.push(byDay.get(day) ?? { day, orders: 0, revenue: 0 });
  }
  return days;
}

function Panel({
  title,
  description,
  className,
  children,
}: {
  title: string;
  description?: string;
  className?: string;
  children: ReactNode;
}) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className={cn('space-y-4', cardClass, className)}>
      <div className="space-y-1">
        <h2 id={headingId} className="text-lg font-semibold">
          {title}
        </h2>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {children}
    </section>
  );
}

/** Loading, error and empty states shared by every panel of the dashboard. */
function QueryState<T>({
  query,
  isEmpty,
  empty,
  children,
}: {
  query: UseQueryResult<T>;
  isEmpty: (data: T) => boolean;
  empty: string;
  children: (data: T) => ReactNode;
}) {
  if (query.isPending) return <p className="text-muted-foreground">Loading...</p>;
  if (query.isError) {
    return (
      <div className="space-y-2">
        <p className="text-destructive">Could not load this: {query.error.message}</p>
        <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
          Try again
        </Button>
      </div>
    );
  }
  if (isEmpty(query.data)) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return <div className={cn(query.isPlaceholderData && 'opacity-60')}>{children(query.data)}</div>;
}

function StatTile({ label, value }: { label: string; value: string }) {
  return (
    <div className={cardClass}>
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold">{value}</p>
    </div>
  );
}

/** Ranked bars on one baseline; every figure is printed, so nothing depends on hovering. */
function CategoryBars({ categories }: { categories: CategoryRevenue[] }) {
  const max = Math.max(...categories.map((category) => category.revenue));
  return (
    <ul className="space-y-3">
      {categories.map((category) => (
        <li key={category.categoryId} className="space-y-1">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate font-medium">{category.categoryName}</span>
            <span className="shrink-0">
              {formatPrice(category.revenue)}
              <span className="ml-2 text-muted-foreground">
                {numberFormat.format(category.unitsSold)} sold
              </span>
            </span>
          </div>
          <div className="h-3 rounded-r-sm bg-muted">
            <div
              className="h-full min-w-0.5 rounded-r-sm bg-primary"
              style={{ width: `${max > 0 ? (category.revenue / max) * 100 : 0}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

const thClass = 'px-3 py-2 font-medium';
const tdClass = 'px-3 py-2';

function RankingTable({ head, children }: { head: ReactNode; children: ReactNode }) {
  return (
    <div className="-mx-3 overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-muted-foreground">
          <tr>{head}</tr>
        </thead>
        <tbody className="divide-y">{children}</tbody>
      </table>
    </div>
  );
}

function RebuildRanking() {
  const rebuild = useRebuildBestSellers();
  return (
    <Panel
      title="Best-seller ranking"
      description="The ranking on the home page lives in Redis and follows every order. If it ever drifts, rebuild it from the orders in PostgreSQL."
    >
      <Button
        variant="outline"
        disabled={rebuild.isPending}
        onClick={() =>
          rebuild.mutate(undefined, {
            onSuccess: ({ products }) =>
              toast.success(`Ranking rebuilt: ${numberFormat.format(products)} products sold`),
            onError: (error) => toast.error(error.message),
          })
        }
      >
        <RefreshCw aria-hidden className={cn(rebuild.isPending && 'animate-spin')} />
        {rebuild.isPending ? 'Rebuilding...' : 'Rebuild ranking'}
      </Button>
    </Panel>
  );
}

export function AdminDashboardPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  // The URL holds the range, so a link to the dashboard shows the same period.
  const { range, rangeError } = useMemo(() => {
    const candidate: StatsRange = {
      from: searchParams.get('from') ?? undefined,
      to: searchParams.get('to') ?? undefined,
    };
    if (statsRangeQuerySchema.safeParse(candidate).success) {
      return { range: candidate, rangeError: null };
    }
    // ISO dates compare correctly as strings.
    const reversed = candidate.from && candidate.to && candidate.from > candidate.to;
    return {
      range: candidate,
      rangeError: reversed ? 'The start date is after the end date.' : 'These dates are not valid.',
    };
  }, [searchParams]);

  const enabled = !rangeError;
  const revenue = useRevenueStats(range, enabled);
  const topProducts = useTopProducts(range, enabled);
  const topCustomers = useTopCustomers(range, enabled);

  const setDate = (key: 'from' | 'to', value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    setSearchParams(next);
  };

  const totals = useMemo(() => {
    const perDay = revenue.data?.perDay ?? [];
    const total = perDay.reduce((sum, day) => sum + day.revenue, 0);
    const orders = perDay.reduce((sum, day) => sum + day.orders, 0);
    return { total, orders, average: orders > 0 ? total / orders : 0 };
  }, [revenue.data]);

  const period = revenue.data
    ? `${formatDate(revenue.data.from)} to ${formatDate(revenue.data.to)}`
    : null;

  return (
    <section className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold">Dashboard</h1>
        <p className="text-sm text-muted-foreground">
          Paid, shipped and delivered orders{period && <>, {period}</>}. Pending and cancelled
          orders are not counted.
        </p>
      </div>

      <div className="grid gap-3 rounded-xl border bg-card p-4 shadow-xs sm:grid-cols-[repeat(2,minmax(0,14rem))_auto] sm:items-end">
        <div className="space-y-1.5">
          <Label htmlFor="stats-from">From</Label>
          <Input
            id="stats-from"
            type="date"
            className="bg-card"
            value={range.from ?? revenue.data?.from ?? ''}
            max={range.to}
            onChange={(event) => setDate('from', event.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="stats-to">To</Label>
          <Input
            id="stats-to"
            type="date"
            className="bg-card"
            value={range.to ?? revenue.data?.to ?? ''}
            min={range.from}
            onChange={(event) => setDate('to', event.target.value)}
          />
        </div>
        <Button
          variant="ghost"
          disabled={!range.from && !range.to}
          onClick={() => setSearchParams({})}
        >
          Last 30 days
        </Button>
        {rangeError && <p className="text-sm text-destructive sm:col-span-3">{rangeError}</p>}
      </div>

      {!rangeError && (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <StatTile label="Revenue" value={revenue.data ? formatPrice(totals.total) : '...'} />
            <StatTile
              label="Orders"
              value={revenue.data ? numberFormat.format(totals.orders) : '...'}
            />
            <StatTile
              label="Average order"
              value={revenue.data ? formatPrice(totals.average) : '...'}
            />
          </div>

          <Panel title="Revenue per day">
            <QueryState
              query={revenue}
              isEmpty={(data) => data.perDay.length === 0}
              empty="No revenue in this period."
            >
              {(data) => {
                const days = fillDays(data.from, data.to, data.perDay);
                return (
                  <div className="space-y-3">
                    <RevenueChart days={days} />
                    <details className="text-sm">
                      <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
                        Show as a table
                      </summary>
                      <div className="mt-2 max-h-64 overflow-y-auto">
                        <RankingTable
                          head={
                            <>
                              <th className={thClass}>Day</th>
                              <th className={cn(thClass, 'text-right')}>Orders</th>
                              <th className={cn(thClass, 'text-right')}>Revenue</th>
                            </>
                          }
                        >
                          {days.map((day) => (
                            <tr key={day.day}>
                              <td className={tdClass}>{formatDate(day.day)}</td>
                              <td className={cn(tdClass, 'text-right')}>{day.orders}</td>
                              <td className={cn(tdClass, 'text-right')}>
                                {formatPrice(day.revenue)}
                              </td>
                            </tr>
                          ))}
                        </RankingTable>
                      </div>
                    </details>
                  </div>
                );
              }}
            </QueryState>
          </Panel>

          <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
            <Panel title="Revenue per category">
              <QueryState
                query={revenue}
                isEmpty={(data) => data.perCategory.length === 0}
                empty="No revenue in this period."
              >
                {(data) => <CategoryBars categories={data.perCategory} />}
              </QueryState>
            </Panel>

            <Panel title={`Top ${TOP_LIMIT} products`} description="Ranked by units sold.">
              <QueryState
                query={topProducts}
                isEmpty={(data) => data.length === 0}
                empty="Nothing was sold in this period."
              >
                {(data) => (
                  <RankingTable
                    head={
                      <>
                        <th className={thClass}>#</th>
                        <th className={thClass}>Product</th>
                        <th className={cn(thClass, 'text-right')}>Units</th>
                        <th className={cn(thClass, 'text-right')}>Revenue</th>
                      </>
                    }
                  >
                    {data.map((product, index) => (
                      <tr key={product.productId}>
                        <td className={cn(tdClass, 'text-muted-foreground')}>{index + 1}</td>
                        <td className={tdClass}>
                          <Link
                            to={`/admin/products/${product.productId}`}
                            className="font-medium hover:text-primary hover:underline"
                          >
                            {product.name}
                          </Link>
                        </td>
                        <td className={cn(tdClass, 'text-right')}>
                          {numberFormat.format(product.unitsSold)}
                        </td>
                        <td className={cn(tdClass, 'text-right whitespace-nowrap')}>
                          {formatPrice(product.revenue)}
                        </td>
                      </tr>
                    ))}
                  </RankingTable>
                )}
              </QueryState>
            </Panel>
          </div>

          <Panel
            title="Customers spending above the average"
            description="Customers whose spending in this period is higher than the average customer's, highest first."
          >
            <QueryState
              query={topCustomers}
              isEmpty={(data) => data.length === 0}
              empty="No customer stands out in this period."
            >
              {(data) => (
                <RankingTable
                  head={
                    <>
                      <th className={thClass}>Customer</th>
                      <th className={thClass}>Email</th>
                      <th className={cn(thClass, 'text-right')}>Orders</th>
                      <th className={cn(thClass, 'text-right')}>Spent</th>
                    </>
                  }
                >
                  {data.map((customer) => (
                    <tr key={customer.userId}>
                      <td className={cn(tdClass, 'font-medium')}>{customer.fullName}</td>
                      <td className={cn(tdClass, 'text-muted-foreground')}>{customer.email}</td>
                      <td className={cn(tdClass, 'text-right')}>{customer.orders}</td>
                      <td className={cn(tdClass, 'text-right whitespace-nowrap')}>
                        {formatPrice(customer.totalSpent)}
                      </td>
                    </tr>
                  ))}
                </RankingTable>
              )}
            </QueryState>
          </Panel>
        </>
      )}

      <RebuildRanking />
    </section>
  );
}
