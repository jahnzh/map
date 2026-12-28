/** Catalog and arrow navigation start a fresh view. Food links use normal page navigation. */
export function viewSwitchUrl(href: string, view: string): URL {
  const url = new URL(href);
  url.searchParams.set('view', view);
  url.searchParams.delete('food');
  return url;
}

/** Only this exact special leaves the globe route. Keep the first view parameter authoritative. */
export function isKaifeng(search: string): boolean {
  return new URLSearchParams(search).get('view') === 'beneath-kaifeng';
}
