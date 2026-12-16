// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mainNavigation } from '@/config/navigation';
import { MobileNav } from './mobile-nav';

vi.mock('next/navigation', () => ({ usePathname: () => '/orders/123' }));

afterEach(cleanup);

const openMenu = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }));
  return screen.getByRole('dialog', { name: 'AI Logistics TMS' });
};

describe('MobileNav', () => {
  it('starts closed, with a labelled button that opens it', () => {
    render(<MobileNav />);

    const trigger = screen.getByRole('button', { name: 'Open navigation' });
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens a panel with every section and marks the current one', () => {
    render(<MobileNav />);
    const panel = openMenu();

    const nav = within(panel).getByRole('navigation', { name: 'Main' });
    const links = within(nav).getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual(
      mainNavigation.map((item) => item.href),
    );
    expect(within(nav).getByRole('link', { name: 'Orders' }).getAttribute('aria-current')).toBe(
      'page',
    );
    expect(panel.contains(document.activeElement)).toBe(true);
  });

  it('closes after a section is chosen', () => {
    render(<MobileNav />);
    const panel = openMenu();
    // Without a mounted Next.js router the click would make jsdom load another document.
    const stayOnPage = (event: Event) => event.preventDefault();
    window.addEventListener('click', stayOnPage);

    fireEvent.click(within(panel).getByRole('link', { name: 'Shipments' }));
    window.removeEventListener('click', stayOnPage);

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes with Escape and with its close button', () => {
    render(<MobileNav />);

    fireEvent.keyDown(openMenu(), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(within(openMenu()).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
