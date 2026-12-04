/**
 * Filters and pagination live in the URL, so a list can be reloaded, shared and navigated back to.
 * These helpers read them through the API's own query contracts and build the links that change
 * them; no client-side state is involved.
 */

/** The `searchParams` of a page. */
export type SearchParams = Record<string, string | string[] | undefined>;

/** The part of a Zod schema used here, so the contracts of `@tms/shared` can be passed as is. */
interface QuerySchema<T> {
  parse(input: unknown): T;
  safeParse(
    input: unknown,
  ):
    | { success: true; data: T }
    | { success: false; error: { issues: readonly { path: readonly PropertyKey[] }[] } };
}

/**
 * Parses the URL with a list query contract. A hand-edited or stale URL must still show the list,
 * so an invalid or empty parameter is ignored and the contract's default applies.
 */
export function parseListQuery<T>(schema: QuerySchema<T>, searchParams: SearchParams): T {
  const input = flatten(searchParams);
  const result = schema.safeParse(input);
  if (result.success) return result.data;

  for (const { path } of result.error.issues) delete input[String(path[0])];
  return schema.parse(input);
}

/** Link to `pathname` keeping the current parameters, except for `changes` (`undefined` removes). */
export function hrefWith(
  pathname: string,
  searchParams: SearchParams,
  changes: Record<string, string | number | undefined>,
): string {
  const params = new URLSearchParams(flatten(searchParams));
  for (const [key, value] of Object.entries(changes)) {
    if (value === undefined) params.delete(key);
    else params.set(key, String(value));
  }
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}

/** First value of each non-empty parameter. */
function flatten(searchParams: SearchParams): Record<string, string> {
  const flat: Record<string, string> = {};
  for (const [key, value] of Object.entries(searchParams)) {
    const first = Array.isArray(value) ? value[0] : value;
    if (first) flat[key] = first;
  }
  return flat;
}
