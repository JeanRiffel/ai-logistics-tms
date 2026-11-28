import {
  Bot,
  Building2,
  Calculator,
  LayoutDashboard,
  MapPinned,
  Package,
  TriangleAlert,
  Truck,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  title: string;
  href: string;
  icon: LucideIcon;
  /** Modules not implemented yet are shown but disabled, to communicate the product roadmap. */
  available: boolean;
}

export const mainNavigation: NavItem[] = [
  { title: 'Dashboard', href: '/', icon: LayoutDashboard, available: true },
  { title: 'Orders', href: '/orders', icon: Package, available: false },
  { title: 'Freight quotes', href: '/freight', icon: Calculator, available: false },
  { title: 'Shipments', href: '/shipments', icon: Truck, available: false },
  { title: 'Tracking', href: '/tracking', icon: MapPinned, available: false },
  { title: 'Occurrences', href: '/occurrences', icon: TriangleAlert, available: false },
  { title: 'Carriers', href: '/carriers', icon: Building2, available: false },
];

export const assistantNavigation: NavItem = {
  title: 'AI Assistant',
  href: '/assistant',
  icon: Bot,
  available: false,
};
