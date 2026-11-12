import argon2 from 'argon2';
import type { LoginInput, PublicUser, RegisterInput, UpdateProfileInput } from '@bk-mart/shared';
import { conflict, unauthorized } from '../../lib/errors.js';
import {
  findUserByEmail,
  findUserById,
  insertUser,
  updateFullName,
  type UserWithHash,
} from './auth.repository.js';

const toPublic = ({ passwordHash: _passwordHash, ...user }: UserWithHash): PublicUser => user;

export async function register(input: RegisterInput): Promise<PublicUser> {
  if (await findUserByEmail(input.email)) throw conflict('Email is already registered');
  const passwordHash = await argon2.hash(input.password);
  const user = await insertUser({ email: input.email, fullName: input.fullName, passwordHash });
  return toPublic(user);
}

export async function login(input: LoginInput): Promise<PublicUser> {
  const user = await findUserByEmail(input.email);
  const valid = user !== null && (await argon2.verify(user.passwordHash, input.password));
  if (!user || !valid) throw unauthorized('Email or password is incorrect');
  return toPublic(user);
}

export async function getUser(id: number): Promise<PublicUser | null> {
  const user = await findUserById(id);
  return user ? toPublic(user) : null;
}

export async function updateProfile(
  id: number,
  input: UpdateProfileInput,
): Promise<PublicUser | null> {
  const user = await updateFullName(id, input.fullName);
  return user ? toPublic(user) : null;
}
