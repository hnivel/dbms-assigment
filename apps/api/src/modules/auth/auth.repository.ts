import type { PublicUser, UserRole } from '@bk-mart/shared';
import { pool, type Queryable } from '../../db/pool.js';

interface UserRow {
  id: number;
  email: string;
  full_name: string;
  role: UserRole;
  password_hash: string;
}

export interface UserWithHash extends PublicUser {
  passwordHash: string;
}

const toUser = (row: UserRow): UserWithHash => ({
  id: row.id,
  email: row.email,
  fullName: row.full_name,
  role: row.role,
  passwordHash: row.password_hash,
});

export async function findUserByEmail(email: string, db: Queryable = pool) {
  const { rows } = await db.query<UserRow>(
    'SELECT id, email, full_name, role, password_hash FROM users WHERE email = $1',
    [email],
  );
  return rows[0] ? toUser(rows[0]) : null;
}

export async function findUserById(id: number, db: Queryable = pool) {
  const { rows } = await db.query<UserRow>(
    'SELECT id, email, full_name, role, password_hash FROM users WHERE id = $1',
    [id],
  );
  return rows[0] ? toUser(rows[0]) : null;
}

export async function insertUser(
  input: { email: string; fullName: string; passwordHash: string },
  db: Queryable = pool,
) {
  const { rows } = await db.query<UserRow>(
    `INSERT INTO users (email, full_name, password_hash)
     VALUES ($1, $2, $3)
     RETURNING id, email, full_name, role, password_hash`,
    [input.email, input.fullName, input.passwordHash],
  );
  return toUser(rows[0]!);
}

export async function updateFullName(id: number, fullName: string, db: Queryable = pool) {
  const { rows } = await db.query<UserRow>(
    `UPDATE users SET full_name = $2 WHERE id = $1
     RETURNING id, email, full_name, role, password_hash`,
    [id, fullName],
  );
  return rows[0] ? toUser(rows[0]) : null;
}
