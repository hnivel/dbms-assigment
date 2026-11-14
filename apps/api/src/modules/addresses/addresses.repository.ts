import type { Address, CreateAddressInput, UpdateAddressInput } from '@bk-mart/shared';
import { pool, type Queryable } from '../../db/pool.js';

interface AddressRow {
  id: number;
  line: string;
  city: string;
  phone: string;
  is_default: boolean;
}

const COLUMNS = 'id, line, city, phone, is_default';

const toAddress = (row: AddressRow): Address => ({
  id: row.id,
  line: row.line,
  city: row.city,
  phone: row.phone,
  isDefault: row.is_default,
});

/**
 * Serialises changes to one customer's addresses, so two concurrent "make default" requests
 * cannot both clear the old default and then collide on the one-default-per-user index.
 * NO KEY UPDATE leaves the foreign-key checks of concurrent inserts (KEY SHARE) unblocked.
 */
export async function lockAddressBook(userId: number, db: Queryable) {
  await db.query('SELECT 1 FROM users WHERE id = $1 FOR NO KEY UPDATE', [userId]);
}

export async function listAddresses(userId: number, db: Queryable = pool) {
  const { rows } = await db.query<AddressRow>(
    `SELECT ${COLUMNS} FROM addresses WHERE user_id = $1 ORDER BY is_default DESC, id DESC`,
    [userId],
  );
  return rows.map(toAddress);
}

export async function hasDefaultAddress(userId: number, db: Queryable) {
  const { rowCount } = await db.query('SELECT 1 FROM addresses WHERE user_id = $1 AND is_default', [
    userId,
  ]);
  return rowCount === 1;
}

export async function clearDefaultAddress(userId: number, db: Queryable) {
  await db.query('UPDATE addresses SET is_default = false WHERE user_id = $1 AND is_default', [
    userId,
  ]);
}

export async function insertAddress(
  userId: number,
  input: Omit<CreateAddressInput, 'isDefault'> & { isDefault: boolean },
  db: Queryable,
) {
  const { rows } = await db.query<AddressRow>(
    `INSERT INTO addresses (user_id, line, city, phone, is_default)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING ${COLUMNS}`,
    [userId, input.line, input.city, input.phone, input.isDefault],
  );
  return toAddress(rows[0]!);
}

export async function updateOwnAddress(
  id: number,
  userId: number,
  input: UpdateAddressInput,
  db: Queryable,
) {
  const { rows } = await db.query<AddressRow>(
    `UPDATE addresses
     SET line = COALESCE($3, line),
         city = COALESCE($4, city),
         phone = COALESCE($5, phone),
         is_default = is_default OR $6
     WHERE id = $1 AND user_id = $2
     RETURNING ${COLUMNS}`,
    [
      id,
      userId,
      input.line ?? null,
      input.city ?? null,
      input.phone ?? null,
      input.isDefault ?? false,
    ],
  );
  return rows[0] ? toAddress(rows[0]) : null;
}

/** Returns whether the deleted address was the default, or null when it does not exist. */
export async function deleteOwnAddress(id: number, userId: number, db: Queryable) {
  const { rows } = await db.query<{ is_default: boolean }>(
    'DELETE FROM addresses WHERE id = $1 AND user_id = $2 RETURNING is_default',
    [id, userId],
  );
  return rows[0]?.is_default ?? null;
}

export async function makeNewestAddressDefault(userId: number, db: Queryable) {
  await db.query(
    `UPDATE addresses SET is_default = true
     WHERE id = (SELECT id FROM addresses WHERE user_id = $1 ORDER BY id DESC LIMIT 1)`,
    [userId],
  );
}
