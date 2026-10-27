import { cn } from '@/lib/utils';

const STAR_COUNT = 5;
const stars = Array.from({ length: STAR_COUNT }, (_, index) => index + 1);

export function Stars({ value }: { value: number }) {
  return (
    <span className="text-amber-500" role="img" aria-label={`${value} out of ${STAR_COUNT} stars`}>
      {'★'.repeat(value)}
      {'☆'.repeat(STAR_COUNT - value)}
    </span>
  );
}

export function StarPicker({
  value,
  onChange,
}: {
  value: number;
  onChange: (rating: number) => void;
}) {
  return (
    <div role="radiogroup" aria-label="Rating" className="flex gap-1">
      {stars.map((star) => (
        <button
          key={star}
          type="button"
          role="radio"
          aria-checked={value === star}
          aria-label={`${star} ${star === 1 ? 'star' : 'stars'}`}
          onClick={() => onChange(star)}
          className={cn(
            'text-2xl leading-none outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
            star <= value ? 'text-amber-500' : 'text-muted-foreground/40',
          )}
        >
          ★
        </button>
      ))}
    </div>
  );
}
