import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../../src/db/pool.js';
import * as addresses from '../../src/modules/addresses/addresses.service.js';
import { getUser, updateProfile } from '../../src/modules/auth/auth.service.js';
import { setLineQuantity } from '../../src/modules/cart/cart.store.js';
import { ensureBuyers, prepareProduct } from '../../src/modules/lab/demo-data.js';
import { checkout, getOrder } from '../../src/modules/orders/orders.service.js';
import { redis } from '../../src/redis/client.js';

let customers: number[];
let productId: number;
let next = 0;
const freshCustomer = () => customers[next++]!;

const home = { line: '268 Ly Thuong Kiet', city: 'Ho Chi Minh City', phone: '0901234567' };
const office = { line: '1 Vo Van Ngan', city: 'Thu Duc', phone: '+84 28 3725 2002' };

const defaultsOf = async (userId: number) =>
  (await addresses.list(userId)).filter((address) => address.isDefault).map(({ id }) => id);

beforeAll(async () => {
  await redis.connect();
  productId = await prepareProduct(100);
  customers = await ensureBuyers(20, `addresses-${Date.now()}`);
});

afterAll(async () => {
  await Promise.all([pool.end(), redis.close()]);
});

describe('address book', () => {
  it('makes the first address the default and keeps later ones optional', async () => {
    const customer = freshCustomer();
    const first = await addresses.create(customer, { ...home, isDefault: false });
    const second = await addresses.create(customer, { ...office, isDefault: false });

    expect(first.isDefault).toBe(true);
    expect(second.isDefault).toBe(false);
    expect(await defaultsOf(customer)).toEqual([first.id]);
  });

  it('moves the default when another address is created or chosen as default', async () => {
    const customer = freshCustomer();
    const first = await addresses.create(customer, { ...home, isDefault: false });
    const second = await addresses.create(customer, { ...office, isDefault: true });
    expect(await defaultsOf(customer)).toEqual([second.id]);

    await addresses.update(customer, first.id, { isDefault: true });
    expect(await defaultsOf(customer)).toEqual([first.id]);
  });

  it('keeps exactly one default when several are chosen at the same moment', async () => {
    const customer = freshCustomer();
    const created = [];
    for (let index = 0; index < 5; index++) {
      created.push(await addresses.create(customer, { ...home, isDefault: false }));
    }

    const outcomes = await Promise.allSettled(
      created.map(({ id }) => addresses.update(customer, id, { isDefault: true })),
    );

    expect(outcomes.every((outcome) => outcome.status === 'fulfilled')).toBe(true);
    expect(await defaultsOf(customer)).toHaveLength(1);
  });

  it('promotes the newest remaining address when the default is deleted', async () => {
    const customer = freshCustomer();
    const first = await addresses.create(customer, { ...home, isDefault: false });
    const second = await addresses.create(customer, { ...office, isDefault: false });
    const third = await addresses.create(customer, { ...home, isDefault: false });

    await addresses.remove(customer, first.id);
    expect(await defaultsOf(customer)).toEqual([third.id]);

    await addresses.remove(customer, third.id);
    await addresses.remove(customer, second.id);
    expect(await addresses.list(customer)).toEqual([]);
  });

  it('updates only the given fields', async () => {
    const customer = freshCustomer();
    const address = await addresses.create(customer, { ...home, isDefault: false });

    const updated = await addresses.update(customer, address.id, { phone: '0912345678' });

    expect(updated).toEqual({ ...address, phone: '0912345678' });
  });

  it("refuses to read, change or delete another customer's address", async () => {
    const owner = freshCustomer();
    const stranger = freshCustomer();
    const address = await addresses.create(owner, { ...home, isDefault: false });

    expect(await addresses.list(stranger)).toEqual([]);
    await expect(
      addresses.update(stranger, address.id, { city: 'Elsewhere' }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(addresses.update(stranger, address.id, { isDefault: true })).rejects.toMatchObject(
      { status: 404 },
    );
    await expect(addresses.remove(stranger, address.id)).rejects.toMatchObject({ status: 404 });
    expect(await addresses.list(owner)).toEqual([address]);
  });
});

describe('shipping address of an order', () => {
  const placeOrder = async (customer: number, addressId: number | null) => {
    await setLineQuantity(customer, productId, 1);
    return checkout(customer, { addressId, paymentMethod: 'cod', simulatePaymentFailure: false });
  };

  it('keeps the address as it was at checkout after the address is edited or deleted', async () => {
    const customer = freshCustomer();
    const address = await addresses.create(customer, { ...home, isDefault: false });

    const order = await placeOrder(customer, address.id);
    expect(order.shippingAddress).toEqual(home);

    await addresses.update(customer, address.id, office);
    expect((await getOrder(customer, order.id)).shippingAddress).toEqual(home);

    await addresses.remove(customer, address.id);
    const afterDelete = await getOrder(customer, order.id);
    expect(afterDelete.shippingAddress).toEqual(home);
    expect(afterDelete.addressId).toBeNull();
  });

  it("refuses another customer's address at checkout", async () => {
    const owner = freshCustomer();
    const address = await addresses.create(owner, { ...home, isDefault: false });

    await expect(placeOrder(freshCustomer(), address.id)).rejects.toMatchObject({ status: 404 });
  });
});

describe('profile', () => {
  it('changes the full name only', async () => {
    const customer = freshCustomer();
    const before = (await getUser(customer))!;

    const after = await updateProfile(customer, { fullName: 'Nguyen Van A' });

    expect(after).toEqual({ ...before, fullName: 'Nguyen Van A' });
  });
});
