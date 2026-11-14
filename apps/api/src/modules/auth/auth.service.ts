import argon2 from 'argon2';
import type { LoginInput, PublicUser, RegisterInput, UpdateProfileInput } from '@bk-mart/shared';
import { conflict, tooManyRequests, unauthorized } from '../../lib/errors.js';
import { redis } from '../../redis/client.js';
import { redisKeys, ttlSeconds } from '../../redis/keys.js';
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

const LOGIN_ATTEMPTS_PER_WINDOW = 5;

/**
 * Counts attempts per client address and email before checking the password, so parallel
 * guesses are counted too, and a stranger cannot lock the owner out from another address.
 * A successful login clears the count.
 */
export async function login(input: LoginInput, clientIp: string): Promise<PublicUser> {
  const key = redisKeys.loginAttempts(clientIp, input.email);
  const [attempts] = await redis
    .multi()
    .incr(key)
    .expire(key, ttlSeconds.loginAttempts, 'NX')
    .exec();
  if (Number(attempts) > LOGIN_ATTEMPTS_PER_WINDOW) {
    throw tooManyRequests('Too many login attempts, try again in 15 minutes');
  }

  const user = await findUserByEmail(input.email);
  const valid = user !== null && (await argon2.verify(user.passwordHash, input.password));
  if (!user || !valid) throw unauthorized('Email or password is incorrect');
  await redis.del(key);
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
