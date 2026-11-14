import type {
  AdminOrderQuery,
  AdminOrderSummary,
  OrderDetail,
  OrderStatus,
  PaymentMethod,
  RowLock,
  ShippingAddress,
} from '@bk-mart/shared';
import { pool, type Queryable } from '../../db/pool.js';
import { ROW_LOCK_SQL } from '../../db/transaction.js';

export interface LockedStock {
  productId: number;
  name: string;
  price: number;
  stock: number;
  isActive: boolean;
}

export interface OrderLine {
  productId: number;
  quantity: number;
  unitPrice: number;
}

/**
 * Locks the inventory rows of the given products until the transaction ends.
 * Rows are locked in product id order so two concurrent checkouts cannot deadlock.
 */
export async function lockInventory(
  productIds: number[],
  db: Queryable,
): Promise<Map<number, LockedStock>> {
  const { rows } = await db.query<{
    product_id: number;
    name: string;
    price: number;
    stock: number;
    is_active: boolean;
  }>(
    `SELECT i.product_id, p.name, p.price, i.stock, p.is_active
     FROM inventory i
     JOIN products p ON p.id = i.product_id
     WHERE i.product_id = ANY($1::bigint[])
     ORDER BY i.product_id
     FOR UPDATE OF i`,
    [productIds],
  );
  return new Map(
    rows.map((row) => [
      row.product_id,
      {
        productId: row.product_id,
        name: row.name,
        price: row.price,
        stock: row.stock,
        isActive: row.is_active,
      },
    ]),
  );
}

/** FOR SHARE keeps the address unchanged until the order holding its snapshot commits. */
export async function findShippingAddress(
  addressId: number,
  userId: number,
  db: Queryable,
): Promise<ShippingAddress | null> {
  const { rows } = await db.query<ShippingAddress>(
    'SELECT line, city, phone FROM addresses WHERE id = $1 AND user_id = $2 FOR SHARE',
    [addressId, userId],
  );
  return rows[0] ?? null;
}

export async function insertOrder(
  order: {
    userId: number;
    addressId: number | null;
    shippingAddress?: ShippingAddress | null;
    flashSaleId?: number;
    total: number;
  },
  db: Queryable,
): Promise<number> {
  const { rows } = await db.query<{ id: number }>(
    `INSERT INTO orders (user_id, address_id, shipping_address, flash_sale_id, total)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [
      order.userId,
      order.addressId,
      order.shippingAddress ?? null,
      order.flashSaleId ?? null,
      order.total,
    ],
  );
  return rows[0]!.id;
}

export async function insertOrderItems(orderId: number, lines: OrderLine[], db: Queryable) {
  await db.query(
    `INSERT INTO order_items (order_id, product_id, quantity, unit_price)
     SELECT $1, product_id, quantity, unit_price
     FROM unnest($2::bigint[], $3::int[], $4::numeric[]) AS line(product_id, quantity, unit_price)`,
    [
      orderId,
      lines.map((line) => line.productId),
      lines.map((line) => line.quantity),
      lines.map((line) => line.unitPrice),
    ],
  );
}

/**
 * Positive quantities take stock out, negative quantities put it back. Rows are locked in product
 * id order first, as in `lockInventory`, so concurrent checkouts and cancellations cannot deadlock.
 */
export async function adjustStock(lines: { productId: number; quantity: number }[], db: Queryable) {
  const productIds = lines.map((line) => line.productId);
  await db.query(
    'SELECT 1 FROM inventory WHERE product_id = ANY($1::bigint[]) ORDER BY product_id FOR UPDATE',
    [productIds],
  );
  await db.query(
    `UPDATE inventory i
     SET stock = i.stock - line.quantity, updated_at = now()
     FROM unnest($1::bigint[], $2::int[]) AS line(product_id, quantity)
     WHERE i.product_id = line.product_id`,
    [productIds, lines.map((line) => line.quantity)],
  );
}

export async function insertPayment(
  payment: { orderId: number; method: PaymentMethod; amount: number },
  db: Queryable,
) {
  await db.query(
    `INSERT INTO payments (order_id, method, amount, status, paid_at)
     VALUES ($1, $2, $3, 'succeeded', now())`,
    [payment.orderId, payment.method, payment.amount],
  );
}

export async function setOrderStatus(orderId: number, status: OrderStatus, db: Queryable) {
  await db.query('UPDATE orders SET status = $2, updated_at = now() WHERE id = $1', [
    orderId,
    status,
  ]);
}

interface OrderDetailRow {
  id: number;
  status: OrderStatus;
  total: number;
  address_id: number | null;
  shipping_address: ShippingAddress | null;
  created_at: Date;
  items: { productId: number; name: string; quantity: number; unitPrice: number }[];
  payment: { method: string; status: string; amount: number; paidAt: string | null } | null;
}

export async function findOrderDetail(
  orderId: number,
  userId: number,
  db: Queryable = pool,
): Promise<OrderDetail | null> {
  const { rows } = await db.query<OrderDetailRow>(
    `SELECT o.id, o.status, o.total, o.address_id, o.shipping_address, o.created_at,
            json_agg(json_build_object(
                'productId', oi.product_id, 'name', p.name,
                'quantity', oi.quantity, 'unitPrice', oi.unit_price
            ) ORDER BY oi.product_id) AS items,
            CASE WHEN pay.id IS NULL THEN NULL ELSE json_build_object(
                'method', pay.method, 'status', pay.status,
                'amount', pay.amount, 'paidAt', pay.paid_at
            ) END AS payment
     FROM orders o
     JOIN order_items oi ON oi.order_id = o.id
     JOIN products p ON p.id = oi.product_id
     LEFT JOIN payments pay ON pay.order_id = o.id
     WHERE o.id = $1 AND o.user_id = $2
     GROUP BY o.id, pay.id`,
    [orderId, userId],
  );
  const row = rows[0];
  if (!row) return null;

  const items = row.items.map((item) => ({
    ...item,
    unitPrice: Number(item.unitPrice),
    lineTotal: Math.round(Number(item.unitPrice) * item.quantity * 100) / 100,
  }));
  return {
    id: row.id,
    status: row.status,
    total: row.total,
    itemCount: items.reduce((sum, item) => sum + item.quantity, 0),
    createdAt: row.created_at.toISOString(),
    addressId: row.address_id,
    shippingAddress: row.shipping_address,
    items,
    payment: row.payment && { ...row.payment, amount: Number(row.payment.amount) },
  };
}

export async function listUserOrders(
  userId: number,
  { page, pageSize }: { page: number; pageSize: number },
  db: Queryable = pool,
) {
  const { rows } = await db.query<{
    id: number;
    status: OrderStatus;
    total: number;
    created_at: Date;
    item_count: number;
    total_count: number;
  }>(
    `SELECT o.id, o.status, o.total, o.created_at,
            (SELECT sum(quantity)::int FROM order_items WHERE order_id = o.id) AS item_count,
            count(*) OVER () AS total_count
     FROM orders o
     WHERE o.user_id = $1
     ORDER BY o.created_at DESC, o.id DESC
     LIMIT $2 OFFSET $3`,
    [userId, pageSize, (page - 1) * pageSize],
  );
  return {
    items: rows.map((row) => ({
      id: row.id,
      status: row.status,
      total: row.total,
      itemCount: row.item_count,
      createdAt: row.created_at.toISOString(),
    })),
    total: rows[0]?.total_count ?? 0,
  };
}

/** Locks the order row so a concurrent status change cannot interleave with the cancellation. */
export async function lockUserOrder(orderId: number, userId: number, db: Queryable) {
  const { rows } = await db.query<{ status: OrderStatus }>(
    'SELECT status FROM orders WHERE id = $1 AND user_id = $2 FOR UPDATE',
    [orderId, userId],
  );
  return rows[0]?.status ?? null;
}

export async function findOrderLines(orderId: number, db: Queryable) {
  const { rows } = await db.query<{ product_id: number; quantity: number }>(
    'SELECT product_id, quantity FROM order_items WHERE order_id = $1 ORDER BY product_id',
    [orderId],
  );
  return rows.map((row) => ({ productId: row.product_id, quantity: row.quantity }));
}

/** Only the filters that are present become conditions (composite WHERE). */
export async function listAllOrders(query: AdminOrderQuery, db: Queryable = pool) {
  const conditions: string[] = [];
  const values: unknown[] = [];
  const bind = (value: unknown) => {
    values.push(value);
    return `$${values.length}`;
  };
  if (query.status) conditions.push(`o.status = ${bind(query.status)}`);
  if (query.from) conditions.push(`o.created_at >= ${bind(query.from)}::date`);
  if (query.to) conditions.push(`o.created_at < ${bind(query.to)}::date + 1`);
  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const limit = bind(query.pageSize);
  const offset = bind((query.page - 1) * query.pageSize);

  const { rows } = await db.query<{
    id: number;
    status: OrderStatus;
    total: number;
    created_at: Date;
    item_count: number;
    customer_email: string;
    total_count: number;
  }>(
    `SELECT o.id, o.status, o.total, o.created_at, u.email AS customer_email,
            (SELECT sum(quantity)::int FROM order_items WHERE order_id = o.id) AS item_count,
            count(*) OVER () AS total_count
     FROM orders o
     JOIN users u ON u.id = o.user_id
     ${where}
     ORDER BY o.created_at DESC, o.id DESC
     LIMIT ${limit} OFFSET ${offset}`,
    values,
  );
  const items: AdminOrderSummary[] = rows.map((row) => ({
    id: row.id,
    status: row.status,
    total: row.total,
    itemCount: row.item_count,
    createdAt: row.created_at.toISOString(),
    customerEmail: row.customer_email,
  }));
  return { items, total: rows[0]?.total_count ?? 0 };
}

export async function findOrderOwner(orderId: number, db: Queryable = pool) {
  const { rows } = await db.query<{ user_id: number }>('SELECT user_id FROM orders WHERE id = $1', [
    orderId,
  ]);
  return rows[0]?.user_id ?? null;
}

/** Locks the order row so concurrent status changes are applied one at a time. */
export async function lockOrder(orderId: number, db: Queryable) {
  const { rows } = await db.query<{ status: OrderStatus; total: number }>(
    'SELECT status, total FROM orders WHERE id = $1 FOR UPDATE',
    [orderId],
  );
  return rows[0] ?? null;
}

export async function refundPayment(orderId: number, db: Queryable) {
  await db.query("UPDATE payments SET status = 'refunded' WHERE order_id = $1", [orderId]);
}

/**
 * Locks the oldest paid order. With FOR UPDATE, concurrent pickers queue behind the same row and
 * work one after another; NOWAIT fails at once; SKIP LOCKED moves on to the next free order.
 */
export async function lockNextPaidOrder(lock: RowLock, db: Queryable) {
  const { rows } = await db.query<{ id: number }>(
    `SELECT id FROM orders WHERE status = 'paid'
     ORDER BY created_at, id
     LIMIT 1
     ${ROW_LOCK_SQL[lock]}`,
  );
  return rows[0]?.id ?? null;
}

/** Puts the units of a cancelled flash-sale order back on sale; returns the sale id, if any. */
export async function returnFlashSaleUnits(orderId: number, db: Queryable) {
  const { rows } = await db.query<{ id: number }>(
    `UPDATE flash_sales f
     SET remaining = f.remaining + oi.quantity
     FROM orders o
     JOIN order_items oi ON oi.order_id = o.id
     WHERE o.id = $1 AND f.id = o.flash_sale_id AND f.remaining + oi.quantity <= f.quantity
     RETURNING f.id`,
    [orderId],
  );
  return rows[0]?.id ?? null;
}
