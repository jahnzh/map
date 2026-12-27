/** Catalog and arrow navigation start a fresh view. Food links use normal page navigation. */
export function viewSwitchUrl(href: string, view: string): URL {
  const url = new URL(href);
  url.searchParams.set('view', view);
  url.searchParams.delete('food');
  return url;
}
