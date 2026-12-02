import type { MapViewDefinition } from './view-types';

type ViewModule = { default?: MapViewDefinition };

// Auto-discover every public view in src/views/<slug>/view.ts
const publicModules = import.meta.glob<ViewModule>('../views/*/view.ts', { eager: true });

// Also auto-discover optional gitignored private/local views in src/views.local/<slug>/view.ts
const localModules = import.meta.glob<ViewModule>('../views.local/*/view.ts', { eager: true });

function collectViews(mods: Record<string, ViewModule>): MapViewDefinition[] {
  const views: MapViewDefinition[] = [];
  for (const mod of Object.values(mods)) {
    if (mod?.default?.id) {
      views.push(mod.default);
    }
  }
  return views;
}

export const ALL_VIEWS: MapViewDefinition[] = [
  ...collectViews(publicModules),
  ...collectViews(localModules),
].sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || a.title.localeCompare(b.title));

export function getViewById(id: string): MapViewDefinition {
  return ALL_VIEWS.find((v) => v.id === id) ?? ALL_VIEWS[0];
}
