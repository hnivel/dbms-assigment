import { zodResolver } from '@hookform/resolvers/zod';
import { createReviewSchema, type CreateReviewInput } from '@bk-mart/shared';
import { Controller, useForm } from 'react-hook-form';
import type { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { StarPicker } from './stars';

interface ReviewFormProps {
  initial?: CreateReviewInput;
  submitLabel: string;
  isPending: boolean;
  error?: string | null;
  onSubmit: (values: CreateReviewInput) => void;
  onCancel: () => void;
}

export function ReviewForm({
  initial,
  submitLabel,
  isPending,
  error,
  onSubmit,
  onCancel,
}: ReviewFormProps) {
  // The schema defaults `body`, so what the form holds (input) differs from what it submits (output).
  const form = useForm<z.input<typeof createReviewSchema>, unknown, CreateReviewInput>({
    resolver: zodResolver(createReviewSchema),
    defaultValues: initial ?? { rating: 0, body: '' },
  });
  const { errors } = form.formState;

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-3" noValidate>
      <div className="space-y-1.5">
        <Label>Your rating</Label>
        <Controller
          control={form.control}
          name="rating"
          render={({ field }) => <StarPicker value={field.value} onChange={field.onChange} />}
        />
        {errors.rating && <p className="text-sm text-destructive">Choose a rating from 1 to 5.</p>}
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="review-body">Your review (optional)</Label>
        <textarea
          id="review-body"
          rows={4}
          aria-invalid={errors.body ? true : undefined}
          className="w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive dark:bg-input/30"
          {...form.register('body')}
        />
        {errors.body && <p className="text-sm text-destructive">{errors.body.message}</p>}
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" disabled={isPending}>
          {isPending ? 'Saving...' : submitLabel}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
