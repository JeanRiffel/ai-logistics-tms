import {
  Building2,
  Calculator,
  LayoutDashboard,
  Package,
  TriangleAlert,
  Truck,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  title: string;
  href: string;
  icon: LucideIcon;
}

/** Only sections that exist: modules not built yet are left out rather than shown disabled. */
export const mainNavigation: NavItem[] = [
  { title: 'Dashboard', href: '/', icon: LayoutDashboard },
  { title: 'Orders', href: '/orders', icon: Package },
  { title: 'Freight quotes', href: '/freight', icon: Calculator },
  { title: 'Shipments', href: '/shipments', icon: Truck },
  { title: 'Occurrences', href: '/occurrences', icon: TriangleAlert },
  { title: 'Carriers', href: '/carriers', icon: Building2 },
];
