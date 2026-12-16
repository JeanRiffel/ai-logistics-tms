/** A `fetch` that sends the session token, when there is one, as `Authorization: Bearer`. */
export function bearerFetch(
  readToken: () => Promise<string | undefined>,
  fetchImpl: typeof globalThis.fetch,
): typeof globalThis.fetch {
  return async (input, init) => {
    const token = await readToken();
    if (!token) return fetchImpl(input, init);
    const headers = new Headers(init?.headers);
    headers.set('authorization', `Bearer ${token}`);
    return fetchImpl(input, { ...init, headers });
  };
}
