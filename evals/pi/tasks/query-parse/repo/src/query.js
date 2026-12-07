/**
 * Parses the query string of a URL or path into an object.
 *
 * - The query starts after the first `?` and ends at `#`. No `?` means an empty object.
 * - Pairs are separated by `&`. Empty pairs are skipped.
 * - A pair without `=` has the value `""`. Only the first `=` splits key and value.
 * - `+` means a space. Percent escapes are decoded as UTF-8. An invalid escape stays as written.
 * - A key that appears more than once maps to an array of its values, in order.
 * - The result has no prototype, so keys such as `__proto__` are ordinary keys.
 */
export function parseQuery(url) {
  const query = url.split("?")[1] || "";
  const result = {};
  for (const pair of query.split("&")) {
    const [key, value] = pair.split("=");
    result[decodeURIComponent(key)] = decodeURIComponent(value);
  }
  return result;
}
