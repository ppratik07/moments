/** Removes the query string from a URL. */
export function stripQueryParams(url: string): string {
  const index = url.indexOf("?");
  return index !== -1 ? url.substring(0, index) : url;
}
