import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { FormMessage } from '@/components/forms/form-message';
import { TextField } from '@/components/forms/text-field';
import { IDLE_FORM } from '@/lib/forms/form-state';
import { ErrorState } from './error-state';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }));

describe('ErrorState', () => {
  it('announces the failure with its reference and offers a retry', () => {
    const html = renderToStaticMarkup(
      <ErrorState
        failure={{
          kind: 'unavailable',
          title: 'Service unavailable',
          message: 'API unreachable.',
          code: 'NETWORK_ERROR',
          requestId: 'req-1',
          fieldErrors: {},
        }}
      />,
    );

    expect(html).toContain('role="alert"');
    expect(html).toContain('Reference: req-1');
    expect(html).toContain('Try again');
    expect(html).not.toContain('NETWORK_ERROR');
  });
});

describe('form feedback', () => {
  it('links a field to its error', () => {
    const html = renderToStaticMarkup(<TextField label="CNPJ" name="cnpj" error="Not valid" />);
    const errorId = /aria-describedby="([^"]+)"/.exec(html)?.[1];

    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain(`id="${errorId}"`);
  });

  it('keeps both live regions in the page before there is anything to say', () => {
    const html = renderToStaticMarkup(<FormMessage state={IDLE_FORM} />);

    expect(html).toContain('role="status"');
    expect(html).toContain('role="alert"');
  });
});
