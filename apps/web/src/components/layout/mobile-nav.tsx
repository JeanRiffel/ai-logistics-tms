'use client';

import { Menu, Route } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { SidebarNav } from './sidebar-nav';

/** The sidebar's navigation in a panel, for screens below `md` where the sidebar is hidden. */
export function MobileNav() {
  const [open, setOpen] = useState(false);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" className="-ml-2 md:hidden">
          <Menu aria-hidden />
          <span className="sr-only">Open navigation</span>
        </Button>
      </SheetTrigger>
      <SheetContent className="bg-sidebar" aria-describedby={undefined}>
        <SheetTitle className="flex h-14 items-center gap-2 border-b px-5">
          <span className="flex size-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <Route className="size-4" aria-hidden />
          </span>
          AI Logistics TMS
        </SheetTitle>
        <nav aria-label="Main" className="px-3">
          <SidebarNav onNavigate={() => setOpen(false)} />
        </nav>
      </SheetContent>
    </Sheet>
  );
}
