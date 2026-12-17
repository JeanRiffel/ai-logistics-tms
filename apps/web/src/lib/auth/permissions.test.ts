import { ApiClientError } from '@tms/api-client';
import { describe, expect, it, vi } from 'vitest';
import { getPermissions } from './permissions';

const session = vi.fn();
vi.mock('server-only', () => ({}));
vi.mock('./session', () => ({ readSessionToken: () => Promise.resolve('token') }));
vi.mock('@/lib/api/server', () => ({ getApiClient: () => ({ auth: { session } }) }));

describe('getPermissions', () => {
  it('is what the API says the session may do', async () => {
    session.mockResolvedValueOnce({ permissions: ['orders:read'] });

    expect([...(await getPermissions())]).toEqual(['orders:read']);
  });

  it('offers nothing when the session cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    session.mockRejectedValueOnce(
      new ApiClientError('Unavailable', { status: 500, code: 'INTERNAL_ERROR' }),
    );

    expect([...(await getPermissions())]).toEqual([]);
  });
});
