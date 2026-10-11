import { useQuery } from '@tanstack/react-query';
import type { Category, Paginated } from '@bk-mart/shared';
import { Card, CardHeader, CardTitle } from '@/components/ui/card';
import { api } from '@/lib/api-client';

export function HomePage() {
  const categories = useQuery({
    queryKey: ['categories', { page: 1 }],
    queryFn: () => api.get<Paginated<Category>>('/categories?pageSize=50'),
  });

  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Shop by category</h1>
      {categories.isPending && <p className="text-muted-foreground">Loading categories...</p>}
      {categories.isError && (
        <p className="text-destructive">Could not load categories: {categories.error.message}</p>
      )}
      {categories.data && (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          {categories.data.items.map((category) => (
            <Card key={category.id}>
              <CardHeader>
                <CardTitle className="text-base">{category.name}</CardTitle>
              </CardHeader>
            </Card>
          ))}
        </div>
      )}
    </section>
  );
}
