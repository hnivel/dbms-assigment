import {
  BatteryCharging,
  Headphones,
  Laptop,
  Package,
  Smartphone,
  Tablet,
  Watch,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';

/** First match wins, so "Headphones" must be tested before "phone". */
const ICONS: [RegExp, LucideIcon][] = [
  [/headphone|earbud|audio/i, Headphones],
  [/phone|mobile/i, Smartphone],
  [/laptop|notebook/i, Laptop],
  [/charger|cable|power/i, BatteryCharging],
  [/tablet/i, Tablet],
  [/watch/i, Watch],
];

/** Products have no photos, so an icon picked from the category name stands in for one. */
export function CategoryIcon({ name, className }: { name: string; className?: string }) {
  const Icon = ICONS.find(([pattern]) => pattern.test(name))?.[1] ?? Package;
  return <Icon aria-hidden className={cn('text-primary', className)} />;
}
