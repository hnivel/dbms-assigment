import { zodResolver } from '@hookform/resolvers/zod';
import {
  createProductSchema,
  type AdminProduct,
  type Category,
  type CreateProductInput,
} from '@bk-mart/shared';
import { useId } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { selectClass, textareaClass } from '@/components/field-styles';
import { FormField } from '@/components/form-field';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { orderCategories } from './category-tree';

interface ProductFormProps {
  /** Must be loaded before the form renders, so the select can show the product's category. */
  categories: Category[];
  /** The product being edited. Its stock is changed in its own panel, so the field is hidden. */
  initial?: AdminProduct;
  submitLabel: string;
  isPending: boolean;
  error?: string | null;
  onSubmit: (values: CreateProductInput) => void;
}

export function ProductForm({
  categories,
  initial,
  submitLabel,
  isPending,
  error,
  onSubmit,
}: ProductFormProps) {
  const categoryFieldId = useId();
  const descriptionFieldId = useId();
  // The schema defaults several fields, so what the form holds (input) differs from what it submits.
  const form = useForm<z.input<typeof createProductSchema>, unknown, CreateProductInput>({
    resolver: zodResolver(createProductSchema),
    defaultValues: initial ?? { name: '', description: '', stock: 0, isActive: true },
  });
  const { errors } = form.formState;

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4" noValidate>
      <FormField label="Name" error={errors.name?.message} {...form.register('name')} />

      <div className="space-y-1.5">
        <Label htmlFor={categoryFieldId}>Category</Label>
        <select
          id={categoryFieldId}
          className={selectClass}
          aria-invalid={errors.categoryId ? true : undefined}
          {...form.register('categoryId', { valueAsNumber: true })}
        >
          <option value="">Choose a category</option>
          {orderCategories(categories).map(({ category, depth }) => (
            <option key={category.id} value={category.id}>
              {depth > 0 ? '  ' : ''}
              {category.name}
            </option>
          ))}
        </select>
        {errors.categoryId && <p className="text-sm text-destructive">Choose a category.</p>}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          label="Price (VND)"
          type="number"
          min={0}
          step="any"
          inputMode="decimal"
          error={errors.price && 'Enter a price from 0 to 1,000,000,000.'}
          {...form.register('price', { valueAsNumber: true })}
        />
        {!initial && (
          <FormField
            label="Stock"
            type="number"
            min={0}
            step={1}
            inputMode="numeric"
            error={errors.stock && 'Enter a whole number, 0 or more.'}
            {...form.register('stock', { valueAsNumber: true })}
          />
        )}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={descriptionFieldId}>Description</Label>
        <textarea
          id={descriptionFieldId}
          rows={6}
          aria-invalid={errors.description ? true : undefined}
          className={textareaClass}
          {...form.register('description')}
        />
        {errors.description && (
          <p className="text-sm text-destructive">{errors.description.message}</p>
        )}
      </div>

      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 size-4 accent-primary"
          {...form.register('isActive')}
        />
        <span>
          <span className="font-medium">Active.</span>{' '}
          <span className="text-muted-foreground">
            Only active products appear in the shop and can be bought.
          </span>
        </span>
      </label>

      {error && <p className="text-sm text-destructive">{error}</p>}
      <Button type="submit" disabled={isPending}>
        {isPending ? 'Saving...' : submitLabel}
      </Button>
    </form>
  );
}
