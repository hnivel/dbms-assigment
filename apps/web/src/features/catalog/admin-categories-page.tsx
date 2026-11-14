import { zodResolver } from '@hookform/resolvers/zod';
import {
  createCategorySchema,
  type Category,
  type CreateCategoryInput,
  type UpdateCategoryInput,
} from '@bk-mart/shared';
import { Pencil, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { Link } from 'react-router';
import { toast } from 'sonner';
import type { z } from 'zod';
import { selectClass } from '@/components/field-styles';
import { FormField } from '@/components/form-field';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { ApiError } from '@/lib/api-client';
import { cn } from '@/lib/utils';
import { useCreateCategory, useDeleteCategory, useUpdateCategory } from './admin-api';
import { useCategories } from './api';
import { orderCategories } from './category-tree';

/** The API answers every constraint error with the same generic 409 text. */
function errorMessage(error: Error) {
  if (error instanceof ApiError && error.status === 409) {
    if (error.message === 'Resource already exists') {
      return 'A category with this name already exists.';
    }
    if (error.message === 'Resource is referenced by other data') {
      return 'This category still has products or subcategories. Move or delete them first.';
    }
  }
  return error.message;
}

interface CategoryFormProps {
  /** Categories that may be chosen as the parent: nesting is one level deep. */
  parents: Category[];
  initial?: Category;
  /** A category that has subcategories has to stay at the top level. */
  parentLocked?: boolean;
  submitLabel: string;
  isPending: boolean;
  error?: string | null;
  onSubmit: (values: CreateCategoryInput, reset: () => void) => void;
  onCancel?: () => void;
}

function CategoryForm({
  parents,
  initial,
  parentLocked = false,
  submitLabel,
  isPending,
  error,
  onSubmit,
  onCancel,
}: CategoryFormProps) {
  const parentFieldId = useId();
  const form = useForm<z.input<typeof createCategorySchema>, unknown, CreateCategoryInput>({
    resolver: zodResolver(createCategorySchema),
    defaultValues: { name: initial?.name ?? '', parentId: initial?.parentId ?? null },
  });

  return (
    <form
      onSubmit={form.handleSubmit((values) => onSubmit(values, () => form.reset()))}
      className="space-y-3"
      noValidate
    >
      <FormField
        label="Name"
        className="bg-card"
        error={form.formState.errors.name?.message}
        {...form.register('name')}
      />
      <div className="space-y-1.5">
        <Label htmlFor={parentFieldId}>Parent category</Label>
        <Controller
          control={form.control}
          name="parentId"
          render={({ field }) => (
            <select
              id={parentFieldId}
              className={selectClass}
              disabled={parentLocked}
              value={field.value ?? ''}
              onBlur={field.onBlur}
              onChange={(event) =>
                field.onChange(event.target.value ? Number(event.target.value) : null)
              }
            >
              <option value="">None (top level)</option>
              {parents.map((parent) => (
                <option key={parent.id} value={parent.id}>
                  {parent.name}
                </option>
              ))}
            </select>
          )}
        />
        {parentLocked && (
          <p className="text-xs text-muted-foreground">
            It has subcategories, so it stays at the top level.
          </p>
        )}
      </div>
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

function EditCategory({
  category,
  parents,
  parentLocked,
  onDone,
}: {
  category: Category;
  parents: Category[];
  parentLocked: boolean;
  onDone: () => void;
}) {
  const update = useUpdateCategory();

  const save = (values: CreateCategoryInput) => {
    // Only what changed is sent: the API refuses an empty update and rebuilds caches on a rename.
    const input: UpdateCategoryInput = {};
    if (values.name !== category.name) input.name = values.name;
    if (values.parentId !== category.parentId) input.parentId = values.parentId;
    if (Object.keys(input).length === 0) return onDone();

    update.mutate(
      { id: category.id, input },
      {
        onSuccess: (saved) => {
          toast.success(`Saved "${saved.name}"`);
          onDone();
        },
      },
    );
  };

  return (
    <CategoryForm
      initial={category}
      parents={parents.filter((parent) => parent.id !== category.id)}
      parentLocked={parentLocked}
      submitLabel="Save"
      isPending={update.isPending}
      error={update.error && errorMessage(update.error)}
      onSubmit={save}
      onCancel={onDone}
    />
  );
}

function NewCategory({ parents }: { parents: Category[] }) {
  const create = useCreateCategory();

  return (
    <aside
      aria-labelledby="new-category-heading"
      className="space-y-3 rounded-xl border bg-card p-4 shadow-xs"
    >
      <h2 id="new-category-heading" className="text-lg font-semibold">
        New category
      </h2>
      <CategoryForm
        parents={parents}
        submitLabel="Add category"
        isPending={create.isPending}
        error={create.error && errorMessage(create.error)}
        onSubmit={(values, reset) =>
          create.mutate(values, {
            onSuccess: (created) => {
              toast.success(`Added "${created.name}"`);
              reset();
            },
          })
        }
      />
    </aside>
  );
}

export function AdminCategoriesPage() {
  const categories = useCategories();
  const remove = useDeleteCategory();
  const [editingId, setEditingId] = useState<number | null>(null);

  const items = categories.data?.items ?? [];
  const topLevel = items.filter((category) => category.parentId === null);
  const hasChildren = (id: number) => items.some((category) => category.parentId === id);

  const confirmAndDelete = (category: Category) => {
    if (!window.confirm(`Delete the category "${category.name}"?`)) return;
    remove.mutate(category.id, {
      onSuccess: () => toast.success(`Deleted "${category.name}"`),
      onError: (error) => toast.error(errorMessage(error)),
    });
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px] lg:items-start">
      <section className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="text-2xl font-semibold">Categories</h1>
          {categories.data && (
            <p className="text-sm text-muted-foreground">
              {items.length} {items.length === 1 ? 'category' : 'categories'}
            </p>
          )}
        </div>

        {categories.isPending && <p className="text-muted-foreground">Loading categories...</p>}

        {categories.isError && (
          <div className="space-y-2">
            <p className="text-destructive">
              Could not load categories: {categories.error.message}
            </p>
            <Button variant="outline" size="sm" onClick={() => void categories.refetch()}>
              Try again
            </Button>
          </div>
        )}

        {categories.data && items.length === 0 && (
          <div className="rounded-xl border border-dashed bg-card py-12 text-center">
            <p className="font-medium">No categories yet.</p>
            <p className="text-sm text-muted-foreground">Add the first one with the form.</p>
          </div>
        )}

        {items.length > 0 && (
          <ul className="divide-y rounded-xl border bg-card shadow-xs">
            {orderCategories(items).map(({ category, depth }) => (
              <li key={category.id} className={cn('px-4 py-3', depth > 0 && 'pl-10')}>
                {editingId === category.id ? (
                  <EditCategory
                    category={category}
                    parents={topLevel}
                    parentLocked={hasChildren(category.id)}
                    onDone={() => setEditingId(null)}
                  />
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className={cn(depth === 0 && 'font-medium')}>{category.name}</p>
                      <Link
                        to={`/admin/products?categoryId=${category.id}`}
                        className="text-xs text-muted-foreground hover:text-primary hover:underline"
                      >
                        View products
                      </Link>
                    </div>
                    <div className="flex gap-1">
                      <Button variant="ghost" size="sm" onClick={() => setEditingId(category.id)}>
                        <Pencil aria-hidden />
                        Edit
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-destructive hover:bg-destructive/5 hover:text-destructive"
                        disabled={remove.isPending}
                        onClick={() => confirmAndDelete(category)}
                      >
                        <Trash2 aria-hidden />
                        Delete
                      </Button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <NewCategory parents={topLevel} />
    </div>
  );
}
