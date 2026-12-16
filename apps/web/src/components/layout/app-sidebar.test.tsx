import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { AppSidebar } from './app-sidebar';

let pathname = '/';
vi.mock('next/navigation', () => ({ usePathname: () => pathname }));

const render = (path: string) => {
  pathname = path;
  return renderToStaticMarkup(<AppSidebar />);
};

describe('AppSidebar', () => {
  it('links every available section', () => {
    const html = render('/');

    for (const href of ['/orders', '/freight', '/shipments', '/occurrences', '/carriers']) {
      expect(html).toContain(`href="${href}"`);
    }
  });

  it('shows no placeholder for sections that do not exist yet', () => {
    const html = render('/');

    expect(html).not.toContain('Soon');
    expect(html).not.toContain('aria-disabled');
    expect(html).not.toContain('href="/tracking"');
    expect(html).not.toContain('href="/assistant"');
  });

  it('marks the current section, including its sub-pages', () => {
    const html = render('/shipments/123/tracking');

    expect(html).toContain('aria-current="page" href="/shipments"');
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
  });
});
