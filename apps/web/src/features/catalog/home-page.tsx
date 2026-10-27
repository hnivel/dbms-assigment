import { Link } from 'react-router';
import { Card, CardHeader, CardTitle } from '@/components/ui/card';
import { useCategories } from './api';

export function HomePage() {
  const categories = useCategories();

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
            <Link key={category.id} to={`/products?categoryId=${category.id}`}>
              <Card className="transition-shadow hover:shadow-md">
                <CardHeader>
                  <CardTitle className="text-base">{category.name}</CardTitle>
                </CardHeader>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
