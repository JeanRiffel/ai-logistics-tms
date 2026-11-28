'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Badge } from '@/components/ui/badge';
import { assistantNavigation, mainNavigation, type NavItem } from '@/config/navigation';
import { cn } from '@/lib/utils';

// Icons are components (functions) and cannot cross the server/client boundary as props,
// so the client component resolves its items from a serializable key.
const groups = {
  main: mainNavigation,
  assistant: [assistantNavigation],
} satisfies Record<string, NavItem[]>;

export function SidebarNav({ group }: { group: keyof typeof groups }) {
  const pathname = usePathname();
  const items = groups[group];

  return (
    <ul className="flex flex-col gap-1">
      {items.map((item) => {
        const active = item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
        const Icon = item.icon;
        const className = cn(
          'flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors',
          active
            ? 'bg-sidebar-accent text-sidebar-accent-foreground'
            : 'text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
          !item.available && 'pointer-events-none opacity-50',
        );

        return (
          <li key={item.href}>
            {item.available ? (
              <Link
                href={item.href}
                className={className}
                aria-current={active ? 'page' : undefined}
              >
                <Icon className="size-4" aria-hidden />
                {item.title}
              </Link>
            ) : (
              <span className={className} aria-disabled>
                <Icon className="size-4" aria-hidden />
                {item.title}
                <Badge variant="outline" className="ml-auto text-[10px]">
                  Soon
                </Badge>
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
