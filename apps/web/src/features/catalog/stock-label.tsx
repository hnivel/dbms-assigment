const LOW_STOCK_THRESHOLD = 5;

export function StockLabel({ stock }: { stock: number }) {
  if (stock <= 0) return <span className="text-destructive">Out of stock</span>;
  if (stock <= LOW_STOCK_THRESHOLD) {
    return <span className="text-amber-600">Only {stock} left</span>;
  }
  return <span className="text-muted-foreground">In stock</span>;
}
