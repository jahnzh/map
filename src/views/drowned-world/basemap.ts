import type { LayerSpecification, Map } from 'maplibre-gl';

// The simulation is opaque. Skip drawing hidden tiles and prevent label glyphs
// from extending past the limb of the globe. Leave the sky and background alone.
export function hideBasemap(map: Map, layers: LayerSpecification[]) {
  const restore: (() => void)[] = [];
  for (const { id, type } of layers) {
    if (type === 'background' || type === 'hillshade') continue;
    const layer = map.getLayer(id);
    if (!layer) continue;
    const visibility = map.getLayoutProperty(id, 'visibility');
    if (visibility === 'none') continue;
    map.setLayoutProperty(id, 'visibility', 'none');
    restore.push(() => {
      // A style reload can replace a layer with the same id.
      if (map.getLayer(id) === layer) map.setLayoutProperty(id, 'visibility', visibility ?? 'visible');
    });
  }
  return () => restore.forEach(reset => reset());
}
