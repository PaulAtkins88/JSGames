/**
 * Whether a request's `Origin` header is one of `allowed`, a comma-separated list. Fails closed: a
 * missing header, or an empty list, is never allowed.
 */
export function isAllowedOrigin(origin: string | null, allowed: string): boolean {
  if (origin === null) {
    return false;
  }
  return allowed
    .split(',')
    .map((entry) => entry.trim())
    .some((entry) => entry !== '' && entry === origin);
}
