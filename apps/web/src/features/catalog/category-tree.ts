import type { Category } from '@bk-mart/shared';

/** Top-level categories first, each followed by its children. */
export function orderCategories(categories: Category[]) {
  return categories
    .filter((category) => category.parentId === null)
    .flatMap((parent) => [
      { category: parent, depth: 0 },
      ...categories
        .filter((category) => category.parentId === parent.id)
        .map((category) => ({ category, depth: 1 })),
    ]);
}
