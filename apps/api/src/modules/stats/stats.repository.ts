import type { CategoryRevenue, DailyRevenue, TopCustomer, TopProduct } from '@bk-mart/shared';
import { pool } from '../../db/pool.js';

export interface DateRange {
  from: string;
  to: string;
}

// Orders that brought money in; pending (unpaid) and cancelled orders are excluded.
const REVENUE_STATUSES = "('paid', 'shipped', 'delivered')";

export async function revenuePerDay({ from, to }: DateRange): Promise<DailyRevenue[]> {
  const { rows } = await pool.query<{ day: string; orders: number; revenue: number }>(
    `SELECT to_char(date_trunc('day', created_at), 'YYYY-MM-DD') AS day,
            count(*)::int AS orders,
            sum(total) AS revenue
     FROM orders
     WHERE status IN ${REVENUE_STATUSES}
       AND created_at >= $1::date AND created_at < $2::date + 1
     GROUP BY 1
     ORDER BY 1`,
    [from, to],
  );
  return rows;
}

export async function revenuePerCategory({ from, to }: DateRange): Promise<CategoryRevenue[]> {
  const { rows } = await pool.query<{
    category_id: number;
    category_name: string;
    units_sold: number;
    revenue: number;
  }>(
    `SELECT c.id AS category_id, c.name AS category_name,
            sum(oi.quantity)::int AS units_sold,
            sum(oi.quantity * oi.unit_price) AS revenue
     FROM orders o
     JOIN order_items oi ON oi.order_id = o.id
     JOIN products p ON p.id = oi.product_id
     JOIN categories c ON c.id = p.category_id
     WHERE o.status IN ${REVENUE_STATUSES}
       AND o.created_at >= $1::date AND o.created_at < $2::date + 1
     GROUP BY c.id, c.name
     ORDER BY revenue DESC`,
    [from, to],
  );
  return rows.map((row) => ({
    categoryId: row.category_id,
    categoryName: row.category_name,
    unitsSold: row.units_sold,
    revenue: row.revenue,
  }));
}

export async function topProducts({ from, to }: DateRange, limit: number): Promise<TopProduct[]> {
  const { rows } = await pool.query<{
    product_id: number;
    name: string;
    units_sold: number;
    revenue: number;
  }>(
    `SELECT p.id AS product_id, p.name,
            sum(oi.quantity)::int AS units_sold,
            sum(oi.quantity * oi.unit_price) AS revenue
     FROM orders o
     JOIN order_items oi ON oi.order_id = o.id
     JOIN products p ON p.id = oi.product_id
     WHERE o.status IN ${REVENUE_STATUSES}
       AND o.created_at >= $1::date AND o.created_at < $2::date + 1
     GROUP BY p.id, p.name
     ORDER BY units_sold DESC, revenue DESC
     LIMIT $3`,
    [from, to, limit],
  );
  return rows.map((row) => ({
    productId: row.product_id,
    name: row.name,
    unitsSold: row.units_sold,
    revenue: row.revenue,
  }));
}

/** Customers whose spending in the range is above the average spending per paying customer. */
export async function customersAboveAverage(
  { from, to }: DateRange,
  limit: number,
): Promise<TopCustomer[]> {
  const { rows } = await pool.query<{
    user_id: number;
    full_name: string;
    email: string;
    orders: number;
    total_spent: number;
  }>(
    `WITH spending AS (
         SELECT user_id, count(*)::int AS orders, sum(total) AS total_spent
         FROM orders
         WHERE status IN ${REVENUE_STATUSES}
           AND created_at >= $1::date AND created_at < $2::date + 1
         GROUP BY user_id
     )
     SELECT u.id AS user_id, u.full_name, u.email, s.orders, s.total_spent
     FROM spending s
     JOIN users u ON u.id = s.user_id
     WHERE s.total_spent > (SELECT avg(total_spent) FROM spending)
     ORDER BY s.total_spent DESC
     LIMIT $3`,
    [from, to, limit],
  );
  return rows.map((row) => ({
    userId: row.user_id,
    fullName: row.full_name,
    email: row.email,
    orders: row.orders,
    totalSpent: row.total_spent,
  }));
}
