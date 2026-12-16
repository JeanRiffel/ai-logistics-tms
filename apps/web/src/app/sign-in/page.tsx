import { Route } from 'lucide-react';
import type { Metadata } from 'next';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { SignInForm } from '@/features/auth/sign-in-form';

export const metadata: Metadata = { title: 'Sign in' };

export default function SignInPage() {
  return (
    <main className="flex min-h-dvh items-center justify-center px-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <p className="flex items-center gap-2 text-sm font-semibold">
            <Route className="size-4" aria-hidden />
            AI Logistics TMS
          </p>
          <CardTitle>
            <h1>Sign in</h1>
          </CardTitle>
          <CardDescription>Use the account created for you.</CardDescription>
        </CardHeader>
        <CardContent>
          <SignInForm />
        </CardContent>
      </Card>
    </main>
  );
}
