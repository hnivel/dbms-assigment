import { Minus, Plus } from 'lucide-react';
import { useState, type KeyboardEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

interface QuantityInputProps {
  value: number;
  max: number;
  disabled?: boolean;
  label: string;
  onCommit: (quantity: number) => void;
}

/**
 * Minus/plus buttons around a number box. Typing only changes a draft; the quantity is sent
 * on blur or Enter, so typing "12" does not send 1 and then 12. Re-mount with `key={value}`
 * so the draft follows the saved quantity.
 */
export function QuantityInput({ value, max, disabled, label, onCommit }: QuantityInputProps) {
  const [draft, setDraft] = useState(String(value));

  const commit = (next: number) => {
    const quantity = Math.min(Math.max(Math.trunc(next), 1), max);
    if (!Number.isFinite(quantity) || quantity === value) {
      setDraft(String(value));
      return;
    }
    setDraft(String(quantity));
    onCommit(quantity);
  };

  // An emptied box means "never mind", not a quantity of 0 or 1.
  const commitDraft = () => commit(draft.trim() === '' ? Number.NaN : Number(draft));

  // Enter commits through blur: committing here too would send twice, because the box is
  // disabled while saving and losing focus that way fires blur as well.
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') event.currentTarget.blur();
  };

  return (
    <div className="flex items-center gap-1">
      <Button
        variant="outline"
        size="icon-sm"
        aria-label={`Decrease ${label}`}
        disabled={disabled || value <= 1}
        onClick={() => commit(value - 1)}
      >
        <Minus />
      </Button>
      <Input
        type="number"
        min={1}
        max={max}
        value={draft}
        aria-label={label}
        disabled={disabled}
        className="w-16 text-center"
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commitDraft}
        onKeyDown={onKeyDown}
      />
      <Button
        variant="outline"
        size="icon-sm"
        aria-label={`Increase ${label}`}
        disabled={disabled || value >= max}
        onClick={() => commit(value + 1)}
      >
        <Plus />
      </Button>
    </div>
  );
}
