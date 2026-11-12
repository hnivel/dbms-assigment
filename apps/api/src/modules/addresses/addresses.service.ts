import type { Address, CreateAddressInput, UpdateAddressInput } from '@bk-mart/shared';
import { withTransaction } from '../../db/transaction.js';
import { notFound } from '../../lib/errors.js';
import * as repository from './addresses.repository.js';

export const list = (userId: number) => repository.listAddresses(userId);

/** Every customer with at least one address has exactly one default address. */
export async function create(userId: number, input: CreateAddressInput): Promise<Address> {
  return withTransaction(async (client) => {
    await repository.lockAddressBook(userId, client);
    const isDefault = input.isDefault || !(await repository.hasDefaultAddress(userId, client));
    if (input.isDefault) await repository.clearDefaultAddress(userId, client);
    return repository.insertAddress(userId, { ...input, isDefault }, client);
  });
}

export async function update(
  userId: number,
  id: number,
  input: UpdateAddressInput,
): Promise<Address> {
  return withTransaction(async (client) => {
    await repository.lockAddressBook(userId, client);
    if (input.isDefault) await repository.clearDefaultAddress(userId, client);
    const address = await repository.updateOwnAddress(id, userId, input, client);
    if (!address) throw notFound('Address not found');
    return address;
  });
}

export async function remove(userId: number, id: number): Promise<void> {
  await withTransaction(async (client) => {
    await repository.lockAddressBook(userId, client);
    const wasDefault = await repository.deleteOwnAddress(id, userId, client);
    if (wasDefault === null) throw notFound('Address not found');
    if (wasDefault) await repository.makeNewestAddressDefault(userId, client);
  });
}
