import { Route } from 'lucide-react';
import Link from 'next/link';
import { Separator } from '@/components/ui/separator';
import { SidebarNav } from './sidebar-nav';

export function AppSidebar() {
  return (
    <aside className="hidden w-64 shrink-0 flex-col border-r bg-sidebar md:flex">
      <Link href="/" className="flex h-14 items-center gap-2 px-5 font-semibold tracking-tight">
        <span className="flex size-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
          <Route className="size-4" aria-hidden />
        </span>
        AI Logistics TMS
      </Link>
      <Separator />
      <nav aria-label="Main" className="flex flex-1 flex-col gap-6 p-3">
        <SidebarNav group="main" />
        <div className="mt-auto">
          <p className="px-3 pb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Intelligence
          </p>
          <SidebarNav group="assistant" />
        </div>
      </nav>
    </aside>
  );
}
