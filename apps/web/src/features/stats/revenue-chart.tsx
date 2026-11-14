import type { DailyRevenue } from '@bk-mart/shared';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatDate, formatPrice } from '@/lib/format';

const tickDay = new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit' });
const compact = new Intl.NumberFormat('vi-VN', { notation: 'compact', maximumFractionDigits: 1 });
const axisTick = { fill: 'var(--muted-foreground)', fontSize: 12 };

function DayTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: { payload: DailyRevenue }[];
}) {
  const day = payload?.[0]?.payload;
  if (!active || !day) return null;
  return (
    <div className="rounded-lg border bg-card px-3 py-2 text-sm shadow-md">
      <p className="text-muted-foreground">{formatDate(day.day)}</p>
      <p className="font-semibold">{formatPrice(day.revenue)}</p>
      <p className="text-muted-foreground">
        {day.orders} {day.orders === 1 ? 'order' : 'orders'}
      </p>
    </div>
  );
}

/** One series (revenue per day), so the title names it and there is no legend. */
export function RevenueChart({ days }: { days: DailyRevenue[] }) {
  return (
    <ResponsiveContainer width="100%" height={260}>
      <AreaChart data={days} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--border)" />
        <XAxis
          dataKey="day"
          tickFormatter={(day: string) => tickDay.format(new Date(day))}
          tick={axisTick}
          tickLine={false}
          axisLine={{ stroke: 'var(--border)' }}
          minTickGap={24}
        />
        <YAxis
          tickFormatter={(value: number) => compact.format(value)}
          tick={axisTick}
          tickLine={false}
          axisLine={false}
          width={56}
        />
        <Tooltip
          content={<DayTooltip />}
          cursor={{ stroke: 'var(--muted-foreground)', strokeWidth: 1 }}
          isAnimationActive={false}
        />
        {/* Straight segments: a smoothed curve would invent revenue between two days. */}
        <Area
          type="linear"
          dataKey="revenue"
          stroke="var(--primary)"
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
          fill="var(--primary)"
          fillOpacity={0.1}
          activeDot={{ r: 4, fill: 'var(--primary)', stroke: 'var(--card)', strokeWidth: 2 }}
          isAnimationActive={false}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}
