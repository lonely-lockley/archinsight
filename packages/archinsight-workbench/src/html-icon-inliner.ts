import type { GraphvizIconPlacement } from '@insight/language/diagram-viewer-runtime';

export function inlineBundledGraphvizIcons(
  svg: string,
  placements: readonly GraphvizIconPlacement[],
  assets: Readonly<Record<string, string>>,
): string {
  if (placements.length === 0) return svg;
  const placementsBySlot = new Map(placements.map((placement) => [placement.slotId, placement]));
  const found = new Set<string>();
  const result = svg.replace(
    /<g\b[^>]*><a\b[^>]*(?:xlink:href|href)="#([^"]+)"[^>]*>([\s\S]*?)<\/a>\s*<\/g>/g,
    (match, slotId: string, content: string) => {
      const placement = placementsBySlot.get(slotId);
      if (placement === undefined) return match;
      const asset = assets[placement.iconId];
      if (asset === undefined) throw new Error(`Technology icon '${placement.iconId}' is missing from the HTML bundle`);
      found.add(slotId);
      return inlineIcon(placement, asset, content);
    },
  );
  const missing = placements.find(({ slotId }) => !found.has(slotId));
  if (missing !== undefined) throw new Error(`Graphviz icon slot '${missing.slotId}' is missing`);
  return result;
}

function inlineIcon(placement: GraphvizIconPlacement, asset: string, content: string): string {
  const points = /<polygon\b[^>]*\bpoints="([^"]+)"[^>]*\/>/.exec(content)?.[1];
  const bounds = polygonBounds(points);
  if (bounds === undefined) throw new Error(`Graphviz icon slot '${placement.slotId}' has no geometry`);
  const padding = Math.min(4, bounds.width / 5, bounds.height / 5);
  const color = escapeXml(placement.color);
  const nested = asset.replaceAll('currentColor', color).replace(/<svg\b([^>]*)>/i, (_root, attributes: string) => {
    const cleaned = attributes.replace(/\s(?:x|y|width|height|color|preserveAspectRatio|pointer-events)="[^"]*"/gi, '');
    return `<svg${cleaned} x="${number(bounds.x + padding)}" y="${number(bounds.y + padding)}" width="${number(bounds.width - padding * 2)}" height="${number(bounds.height - padding * 2)}" preserveAspectRatio="xMidYMid meet" pointer-events="none">`;
  });
  return `<g id="${escapeXml(placement.slotId)}" class="technology-icon" pointer-events="none">${nested}</g>`;
}

function polygonBounds(points: string | undefined): { x: number; y: number; width: number; height: number } | undefined {
  if (points === undefined) return undefined;
  const coordinates = points.trim().split(/\s+/).map((pair) => pair.split(',').map(Number));
  if (coordinates.length < 3 || coordinates.some(([x, y]) => !Number.isFinite(x) || !Number.isFinite(y))) return undefined;
  const xs = coordinates.map(([x]) => x!);
  const ys = coordinates.map(([, y]) => y!);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  const width = Math.max(...xs) - x;
  const height = Math.max(...ys) - y;
  return width <= 0 || height <= 0 ? undefined : { x, y, width, height };
}

function number(value: number): string {
  return String(Math.round(value * 1000) / 1000);
}

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
