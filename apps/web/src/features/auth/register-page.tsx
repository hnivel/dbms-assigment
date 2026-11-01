import { zodResolver } from '@hookform/resolvers/zod';
import { registerSchema, type RegisterInput } from '@bk-mart/shared';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { FormField } from '@/components/form-field';
import { useRegister } from './api';

export function RegisterPage() {
  const navigate = useNavigate();
  const registerUser = useRegister();
  const form = useForm<RegisterInput>({ resolver: zodResolver(registerSchema) });

  const onSubmit = form.handleSubmit((values) =>
    registerUser.mutate(values, { onSuccess: () => navigate('/') }),
  );

  return (
    <div className="mx-auto mt-16 max-w-sm">
      <Card>
        <CardHeader>
          <CardTitle>Create an account</CardTitle>
          <CardDescription>Shop faster and follow your orders.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={onSubmit} className="space-y-4" noValidate>
            <FormField
              label="Full name"
              autoComplete="name"
              error={form.formState.errors.fullName?.message}
              {...form.register('fullName')}
            />
            <FormField
              label="Email"
              type="email"
              autoComplete="email"
              error={form.formState.errors.email?.message}
              {...form.register('email')}
            />
            <FormField
              label="Password"
              type="password"
              autoComplete="new-password"
              error={form.formState.errors.password?.message}
              {...form.register('password')}
            />
            {registerUser.error && (
              <p className="text-sm text-destructive">{registerUser.error.message}</p>
            )}
            <Button type="submit" className="w-full" disabled={registerUser.isPending}>
              {registerUser.isPending ? 'Creating account...' : 'Create account'}
            </Button>
          </form>
          <p className="mt-4 text-center text-sm text-muted-foreground">
            Already have an account?{' '}
            <Link to="/login" className="font-medium text-primary hover:underline">
              Log in
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
