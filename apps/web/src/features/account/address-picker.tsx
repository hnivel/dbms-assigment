import type { Address } from '@bk-mart/shared';
import type { UseQueryResult } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { AddressForm } from './address-form';
import { AddressText } from './address-text';
import { useCreateAddress } from './api';

interface AddressPickerProps {
  addresses: UseQueryResult<Address[]>;
  /** The address the order will go to, or null while the customer has none. */
  selectedId: number | null;
  onSelect: (id: number) => void;
}

/** Checkout step: pick one of the saved addresses or add a new one without leaving the page. */
export function AddressPicker({ addresses, selectedId, onSelect }: AddressPickerProps) {
  const create = useCreateAddress();
  const [adding, setAdding] = useState(false);
  const isEmpty = addresses.data?.length === 0;

  return (
    <section
      aria-labelledby="delivery-heading"
      className="space-y-3 rounded-2xl border bg-card p-4 shadow-xs sm:p-6"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="delivery-heading" className="text-lg font-semibold">
          Delivery address
        </h2>
        <Link to="/profile" className="text-sm text-primary hover:underline">
          Manage addresses
        </Link>
      </div>

      {addresses.isPending && <p className="text-muted-foreground">Loading addresses...</p>}

      {addresses.isError && (
        <div className="space-y-2">
          <p className="text-destructive">Could not load addresses: {addresses.error.message}</p>
          <Button variant="outline" size="sm" onClick={() => void addresses.refetch()}>
            Try again
          </Button>
        </div>
      )}

      {addresses.data && addresses.data.length > 0 && (
        <div
          role="radiogroup"
          aria-labelledby="delivery-heading"
          className="grid gap-3 sm:grid-cols-2"
        >
          {addresses.data.map((address) => (
            <label
              key={address.id}
              className={cn(
                'flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50',
                selectedId === address.id
                  ? 'border-primary bg-primary/5'
                  : 'hover:border-primary/40',
              )}
            >
              <input
                type="radio"
                name="addressId"
                value={address.id}
                checked={selectedId === address.id}
                onChange={() => onSelect(address.id)}
                className="mt-1 size-4 accent-primary"
              />
              <span className="min-w-0 space-y-1">
                <AddressText address={address} />
                {address.isDefault && (
                  <span className="inline-flex rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary">
                    Default
                  </span>
                )}
              </span>
            </label>
          ))}
        </div>
      )}

      {isEmpty && (
        <p className="text-sm text-muted-foreground">
          You have no saved address yet. Add one to have this order delivered.
        </p>
      )}

      {addresses.data &&
        (adding || isEmpty ? (
          <div className="rounded-xl border border-dashed p-4">
            <AddressForm
              submitLabel="Save address"
              isPending={create.isPending}
              error={create.error?.message}
              onSubmit={(values) =>
                create.mutate(values, {
                  onSuccess: (created) => {
                    onSelect(created.id);
                    setAdding(false);
                  },
                })
              }
              onCancel={
                isEmpty
                  ? undefined
                  : () => {
                      create.reset();
                      setAdding(false);
                    }
              }
            />
          </div>
        ) : (
          <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
            <Plus aria-hidden />
            Add a new address
          </Button>
        ))}
    </section>
  );
}
