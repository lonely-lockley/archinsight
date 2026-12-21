const allowedSvgElements = new Set([
  'a',
  'circle',
  'clippath',
  'defs',
  'desc',
  'ellipse',
  'g',
  'line',
  'lineargradient',
  'marker',
  'path',
  'polygon',
  'polyline',
  'rect',
  'stop',
  'svg',
  'text',
  'title',
  'tspan'
]);

const allowedSvgAttributes = new Set([
  'aria-label',
  'class',
  'clip-rule',
  'clip-path',
  'cx',
  'cy',
  'd',
  'data-flow-participant-id',
  'dominant-baseline',
  'fill',
  'fill-rule',
  'fill-opacity',
  'font-family',
  'font-size',
  'font-style',
  'font-weight',
  'height',
  'href',
  'id',
  'marker-end',
  'markerheight',
  'marker-mid',
  'marker-start',
  'markerunits',
  'markerwidth',
  'offset',
  'opacity',
  'orient',
  'points',
  'preserveaspectratio',
  'r',
  'refx',
  'refy',
  'role',
  'rx',
  'ry',
  'stop-color',
  'stop-opacity',
  'stroke',
  'stroke-dasharray',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-miterlimit',
  'stroke-opacity',
  'stroke-width',
  'text-anchor',
  'transform',
  'viewbox',
  'width',
  'x',
  'x1',
  'x2',
  'xlink:href',
  'xmlns',
  'xmlns:xlink',
  'xml:space',
  'y',
  'y1',
  'y2'
]);

const urlAttributeNames = new Set(['href', 'xlink:href']);

export interface SanitizeSvgOptions {
  /** Enables CSS emitted by a trusted in-process renderer. */
  readonly generatedStyles?: boolean;
}

export function sanitizeSvg(rawSvg: string | undefined, options: SanitizeSvgOptions = {}): string | undefined {
  if (rawSvg === undefined) {
    return undefined;
  }
  if (typeof DOMParser === 'undefined' || typeof XMLSerializer === 'undefined') {
    return '';
  }
  const document = new DOMParser().parseFromString(rawSvg, 'image/svg+xml');
  if (document.querySelector('parsererror') !== null || document.documentElement.nodeName !== 'svg') {
    return '';
  }
  sanitizeNode(document.documentElement, options);
  return new XMLSerializer().serializeToString(document.documentElement);
}

function sanitizeNode(node: Element, options: SanitizeSvgOptions): void {
  for (const child of Array.from(node.children)) {
    const tagName = child.tagName.split(':').at(-1)?.toLowerCase() ?? child.tagName.toLowerCase();
    if (tagName === 'style') {
      if (options.generatedStyles !== true || !safeGeneratedCss(child.textContent ?? '')) child.remove();
      continue;
    }
    if (!allowedSvgElements.has(tagName)) {
      child.remove();
      continue;
    }
    sanitizeAttributes(child, options);
    sanitizeNode(child, options);
  }
  sanitizeAttributes(node, options);
}

function sanitizeAttributes(element: Element, options: SanitizeSvgOptions): void {
  for (const attribute of Array.from(element.attributes)) {
    const name = attribute.name;
    const normalizedName = name.toLowerCase();
    if (normalizedName === 'style') {
      if (options.generatedStyles !== true || !safeGeneratedCss(attribute.value)) element.removeAttribute(name);
      continue;
    }
    if (normalizedName.startsWith('on') || !allowedSvgAttributes.has(normalizedName)) {
      element.removeAttribute(name);
      continue;
    }
    if (urlAttributeNames.has(normalizedName) && !isAllowedSvgUrl(attribute.value)) {
      element.removeAttribute(name);
      continue;
    }
    if (containsExternalCssUrl(attribute.value)) {
      element.removeAttribute(name);
    }
  }
}

function safeGeneratedCss(value: string): boolean {
  return !/@import|expression\s*\(|javascript\s*:|behavior\s*:|-moz-binding|url\s*\(\s*['"]?(?!#)/i.test(value);
}

function isAllowedSvgUrl(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.startsWith('#') || trimmed.startsWith('insight://goto?');
}

function containsExternalCssUrl(value: string): boolean {
  return /url\s*\(/i.test(value) && !/url\s*\(\s*['"]?#/i.test(value);
}
