import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle } from '@/components/ui/card';
import { useCategories } from './api';
import { CategoryIcon } from './category-icon';

function Hero() {
  return (
    <section className="overflow-hidden rounded-2xl bg-linear-to-br from-primary to-[oklch(0.62_0.15_235)] px-6 py-10 text-primary-foreground sm:px-10">
      <div className="max-w-xl space-y-3">
        <h1 className="text-3xl font-bold sm:text-4xl">Electronics you will love</h1>
        <p className="text-primary-foreground/90">
          Phones, laptops, headphones and chargers. Compare ratings and reviews, check the stock and
          order in a few clicks.
        </p>
        <Button size="lg" variant="secondary" asChild>
          <Link to="/products">Shop all products</Link>
        </Button>
      </div>
    </section>
  );
}

export function HomePage() {
  const categories = useCategories();

  return (
    <div className="space-y-8">
      <Hero />
      <section className="space-y-4">
        <h2 className="text-xl font-semibold">Shop by category</h2>
        {categories.isPending && <p className="text-muted-foreground">Loading categories...</p>}
        {categories.isError && (
          <p className="text-destructive">Could not load categories: {categories.error.message}</p>
        )}
        {categories.data && (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
            {categories.data.items.map((category) => (
              <Link
                key={category.id}
                to={`/products?categoryId=${category.id}`}
                className="group rounded-xl outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <Card className="h-full transition group-hover:-translate-y-0.5 group-hover:border-primary/40 group-hover:shadow-md">
                  <CardHeader className="items-center gap-3 text-center">
                    <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-secondary">
                      <CategoryIcon name={category.name} className="size-7" />
                    </span>
                    <CardTitle className="text-base group-hover:text-primary">
                      {category.name}
                    </CardTitle>
                  </CardHeader>
                </Card>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
