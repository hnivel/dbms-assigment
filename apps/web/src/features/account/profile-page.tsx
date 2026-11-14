import { zodResolver } from '@hookform/resolvers/zod';
import {
  updateProfileSchema,
  type Address,
  type CreateAddressInput,
  type PublicUser,
  type UpdateAddressInput,
  type UpdateProfileInput,
} from '@bk-mart/shared';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { FormField } from '@/components/form-field';
import { Button } from '@/components/ui/button';
import { useCurrentUser, useUpdateProfile } from '@/features/auth/api';
import { AddressForm } from './address-form';
import { AddressText } from './address-text';
import { useAddresses, useCreateAddress, useDeleteAddress, useUpdateAddress } from './api';

const cardClass = 'rounded-2xl border bg-card p-4 shadow-xs sm:p-6';

function AccountCard({ user }: { user: PublicUser }) {
  const update = useUpdateProfile();
  const form = useForm<UpdateProfileInput>({
    resolver: zodResolver(updateProfileSchema),
    defaultValues: { fullName: user.fullName },
  });

  const save = form.handleSubmit((values) => {
    if (values.fullName === user.fullName) {
      toast.info('Nothing has changed.');
      return;
    }
    update.mutate(values, { onSuccess: () => toast.success('Name saved') });
  });

  return (
    <section aria-labelledby="account-heading" className={`space-y-4 ${cardClass}`}>
      <h2 id="account-heading" className="text-lg font-semibold">
        Account
      </h2>
      <dl className="text-sm">
        <dt className="text-muted-foreground">Email</dt>
        <dd className="font-medium break-all">{user.email}</dd>
      </dl>
      <form onSubmit={save} className="space-y-3" noValidate>
        <FormField
          label="Full name"
          autoComplete="name"
          error={form.formState.errors.fullName && 'Enter your name (up to 100 characters).'}
          {...form.register('fullName')}
        />
        {update.error && <p className="text-sm text-destructive">{update.error.message}</p>}
        <Button type="submit" disabled={update.isPending}>
          {update.isPending ? 'Saving...' : 'Save name'}
        </Button>
      </form>
    </section>
  );
}

function EditAddress({ address, onDone }: { address: Address; onDone: () => void }) {
  const update = useUpdateAddress();

  const save = (values: CreateAddressInput) => {
    // The API refuses an empty update, so only what changed is sent.
    const input: UpdateAddressInput = {};
    if (values.line !== address.line) input.line = values.line;
    if (values.city !== address.city) input.city = values.city;
    if (values.phone !== address.phone) input.phone = values.phone;
    if (Object.keys(input).length === 0) return onDone();

    update.mutate(
      { id: address.id, input },
      {
        onSuccess: () => {
          toast.success('Address saved');
          onDone();
        },
      },
    );
  };

  return (
    <AddressForm
      initial={address}
      submitLabel="Save"
      isPending={update.isPending}
      error={update.error?.message}
      onSubmit={save}
      onCancel={onDone}
    />
  );
}

function AddressCard({ address, onEdit }: { address: Address; onEdit: () => void }) {
  const update = useUpdateAddress();
  const remove = useDeleteAddress();
  const busy = update.isPending || remove.isPending;

  const makeDefault = () =>
    update.mutate(
      { id: address.id, input: { isDefault: true } },
      {
        onSuccess: () => toast.success('Default address changed'),
        onError: (error) => toast.error(error.message),
      },
    );

  const confirmAndDelete = () => {
    if (!window.confirm(`Delete the address "${address.line}"? Past orders keep their copy.`)) {
      return;
    }
    remove.mutate(address.id, {
      onSuccess: () => toast.success('Address deleted'),
      onError: (error) => toast.error(error.message),
    });
  };

  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="space-y-1">
        <AddressText address={address} />
        {address.isDefault && (
          <span className="inline-flex rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary">
            Default
          </span>
        )}
      </div>
      <div className="flex flex-wrap gap-1">
        {!address.isDefault && (
          <Button variant="ghost" size="sm" disabled={busy} onClick={makeDefault}>
            Make default
          </Button>
        )}
        <Button variant="ghost" size="sm" disabled={busy} onClick={onEdit}>
          Edit
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="text-destructive hover:bg-destructive/5 hover:text-destructive"
          disabled={busy}
          onClick={confirmAndDelete}
        >
          Delete
        </Button>
      </div>
    </div>
  );
}

function AddressBook() {
  const addresses = useAddresses();
  const create = useCreateAddress();
  const [editingId, setEditingId] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);

  return (
    <section aria-labelledby="addresses-heading" className={`space-y-4 ${cardClass}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="addresses-heading" className="text-lg font-semibold">
          Shipping addresses
        </h2>
        {!adding && (
          <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
            <Plus aria-hidden />
            Add address
          </Button>
        )}
      </div>

      {adding && (
        <div className="rounded-xl border border-dashed p-4">
          <AddressForm
            submitLabel="Add address"
            isPending={create.isPending}
            error={create.error?.message}
            onSubmit={(values) =>
              create.mutate(values, {
                onSuccess: () => {
                  toast.success('Address added');
                  setAdding(false);
                },
              })
            }
            onCancel={() => {
              create.reset();
              setAdding(false);
            }}
          />
        </div>
      )}

      {addresses.isPending && <p className="text-muted-foreground">Loading addresses...</p>}

      {addresses.isError && (
        <div className="space-y-2">
          <p className="text-destructive">Could not load addresses: {addresses.error.message}</p>
          <Button variant="outline" size="sm" onClick={() => void addresses.refetch()}>
            Try again
          </Button>
        </div>
      )}

      {addresses.data && addresses.data.length === 0 && !adding && (
        <p className="text-sm text-muted-foreground">
          No addresses yet. Add one to have your orders delivered.
        </p>
      )}

      {addresses.data && addresses.data.length > 0 && (
        <ul className="divide-y">
          {addresses.data.map((address) => (
            <li key={address.id} className="py-4 first:pt-0 last:pb-0">
              {editingId === address.id ? (
                <EditAddress address={address} onDone={() => setEditingId(null)} />
              ) : (
                <AddressCard address={address} onEdit={() => setEditingId(address.id)} />
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function ProfilePage() {
  // The route sits under RequireAuth, so the user is loaded by the time this renders.
  const { data: user } = useCurrentUser();
  if (!user) return null;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">My profile</h1>
      <div className="grid gap-6 lg:grid-cols-[20rem_1fr] lg:items-start">
        <AccountCard user={user} />
        <AddressBook />
      </div>
    </div>
  );
}
