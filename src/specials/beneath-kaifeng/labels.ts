import { isMap } from './film';

export interface Pin {
  text: string;
  x: number;
  y: number;
  z: number;
}

export function annotate(layer: HTMLElement, labels: Pin[], id: string, w: number, h: number) {
  const hydraulic = id === 'silt' || id === 'dujiangyan';
  const top = h <= 580 ? 64 : 88;
  const bottom = layer.clientHeight - 20;
  const occupied: { x: number; y: number; half: number }[] = [];
  const limit = w < 600 ? 4 : 8;
  for (const label of labels) {
    const anchorX = Math.round(((1 + label.x) * w) / 2);
    const anchorY = Math.round(((1 - label.y) * h) / 2);
    if (Math.abs(label.z) > 1 || anchorX < 0 || anchorX > w || anchorY < 0 || anchorY > h) continue;
    const n = occupied.length;
    const el = (layer.children[n] as HTMLElement) ?? layer.appendChild(document.createElement('span'));
    if (el.textContent !== label.text) el.textContent = label.text;
    const leader = hydraulic || isMap(id);
    const style = leader ? 'pointer' : id === 'street' ? 'year' : '';
    if (el.className !== style) el.className = style;
    const half = el.offsetWidth / 2 + 6;
    if (half * 2 > w) continue;
    // Keep the water and strata visible under their labels. Let the line
    // follow the projected point when the text needs to move in from an edge.
    const x = Math.round(Math.max(half, Math.min(w - half, anchorX)));
    const below =
      (id === 'rivers' && label.text === 'Yangtze' && anchorY + 20 <= bottom) ||
      (isMap(id) && anchorY < top + 20);
    const offset = hydraulic ? Math.min(52, h * 0.085) : leader ? (below ? -34 : 34) : 0;
    const y = Math.round(Math.min(bottom, Math.max(top, anchorY - offset)));
    if (
      Math.abs(anchorX - x) > half - 5 ||
      Math.abs(y + offset - anchorY) > 50 ||
      occupied.some((b) => Math.abs(y - b.y) < 32 && Math.abs(x - b.x) < half + b.half)
    )
      continue;
    if (leader) {
      const direction = anchorY < y ? -1 : 1;
      el.toggleAttribute('data-below', direction < 0);
      el.dataset.river = label.text === 'Yangtze' ? 'yangtze' : '';

      el.style.setProperty('--pin', anchorX - x + 'px');
      el.style.setProperty('--stem', Math.max(0, Math.abs(anchorY - y) - 13) + 'px');
    }
    occupied.push({ x, y, half });
    el.style.transform = `translate(${x}px,${y}px) translate(-50%,-50%)`;
    if (occupied.length === limit) break;
  }
  while (layer.children.length > occupied.length) layer.lastChild!.remove();
}
