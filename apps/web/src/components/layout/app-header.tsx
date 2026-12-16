import { Route } from 'lucide-react';
import { SignOutButton } from '@/features/auth/sign-out-button';
import { MobileNav } from './mobile-nav';

export function AppHeader() {
  return (
    <header className="flex h-14 items-center gap-3 border-b bg-background px-4 md:px-8">
      <MobileNav />
      <span className="flex items-center gap-2 font-semibold md:hidden">
        <Route className="size-4" aria-hidden />
        AI Logistics TMS
      </span>
      <div className="ml-auto flex items-center gap-3 text-sm text-muted-foreground">
        <span className="hidden sm:inline">Operations workspace</span>
        <SignOutButton />
      </div>
    </header>
  );
}
