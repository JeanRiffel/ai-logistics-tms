/**
 * Encodes a value used as one path segment, so an id taken from a URL cannot change which endpoint
 * is called. `.` and `..` survive encoding and would be resolved as relative paths.
 */
export function pathSegment(value: string): string {
  if (value === '' || value === '.' || value === '..') {
    throw new TypeError('Invalid path segment');
  }
  return encodeURIComponent(value);
}
