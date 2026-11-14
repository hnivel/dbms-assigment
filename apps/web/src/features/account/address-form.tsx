import { zodResolver } from '@hookform/resolvers/zod';
import { createAddressSchema, type Address, type CreateAddressInput } from '@bk-mart/shared';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { FormField } from '@/components/form-field';
import { Button } from '@/components/ui/button';

interface AddressFormProps {
  /** The address being edited. The default flag has its own button, so the checkbox is hidden. */
  initial?: Address;
  submitLabel: string;
  isPending: boolean;
  error?: string | null;
  onSubmit: (values: CreateAddressInput) => void;
  onCancel?: () => void;
}

export function AddressForm({
  initial,
  submitLabel,
  isPending,
  error,
  onSubmit,
  onCancel,
}: AddressFormProps) {
  // The schema defaults `isDefault`, so what the form holds (input) differs from what it submits.
  const form = useForm<z.input<typeof createAddressSchema>, unknown, CreateAddressInput>({
    resolver: zodResolver(createAddressSchema),
    defaultValues: {
      line: initial?.line ?? '',
      city: initial?.city ?? '',
      phone: initial?.phone ?? '',
      isDefault: false,
    },
  });
  const { errors } = form.formState;

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-3" noValidate>
      <FormField
        label="Street address"
        autoComplete="street-address"
        error={errors.line && 'Enter the street address (up to 200 characters).'}
        {...form.register('line')}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField
          label="City"
          autoComplete="address-level2"
          error={errors.city && 'Enter the city (up to 100 characters).'}
          {...form.register('city')}
        />
        <FormField
          label="Phone"
          type="tel"
          autoComplete="tel"
          error={errors.phone && 'Enter a phone number of 8 to 20 digits.'}
          {...form.register('phone')}
        />
      </div>
      {!initial && (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            {...form.register('isDefault')}
          />
          Use as my default address
        </label>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" disabled={isPending}>
          {isPending ? 'Saving...' : submitLabel}
        </Button>
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
