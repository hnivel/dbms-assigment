import { forwardRef, useId, type ComponentProps } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

type FormFieldProps = ComponentProps<typeof Input> & { label: string; error?: string };

/** Label, input and validation message wired together for react-hook-form's `register`. */
export const FormField = forwardRef<HTMLInputElement, FormFieldProps>(
  ({ label, error, ...inputProps }, ref) => {
    const id = useId();
    return (
      <div className="space-y-1.5">
        <Label htmlFor={id}>{label}</Label>
        <Input id={id} ref={ref} aria-invalid={error ? true : undefined} {...inputProps} />
        {error && <p className="text-sm text-destructive">{error}</p>}
      </div>
    );
  },
);
FormField.displayName = 'FormField';
