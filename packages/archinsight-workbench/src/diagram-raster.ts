const maxRasterDimension = 8192;
const maxSourcePixels = 16_777_216;
const cssPixelsPerInch = 96;

export const pngExportDpi = 200;
// Limit the destination bitmap to 80 MiB of RGBA pixels before encoding.
export const maxPngPixels = 20 * 1024 * 1024;

export async function svgToCanvas(svg: string, dpi = pngExportDpi): Promise<HTMLCanvasElement> {
  const dimensions = svgDimensions(svg);
  validateRasterDimensions(dimensions.width, dimensions.height, maxSourcePixels);
  const svgUrl = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('SVG image could not be decoded'));
      image.src = svgUrl;
    });
    const intrinsicWidth = image.naturalWidth || dimensions.width || 1200;
    const intrinsicHeight = image.naturalHeight || dimensions.height || 800;
    const { width, height } = rasterDimensionsAtDpi(intrinsicWidth, intrinsicHeight, dpi);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    try {
      const context = canvas.getContext('2d');
      if (context === null) throw new Error('No 2D context');
      // Some browsers provide a context even if the canvas is too large to draw on.
      context.fillRect(0, 0, 1, 1);
      if (context.getImageData(0, 0, 1, 1).data[3] !== 255) throw new Error('Canvas did not draw');
      context.clearRect(0, 0, 1, 1);
      context.drawImage(image, 0, 0, width, height);
    } catch (cause) {
      throw new Error(`Canvas is not available for a ${width} × ${height} PNG. Export as SVG to preserve detail.`, { cause });
    }
    return canvas;
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

export function rasterDimensionsAtDpi(
  width: number,
  height: number,
  dpi = pngExportDpi
): { width: number; height: number } {
  if (!Number.isFinite(dpi) || dpi <= 0) {
    throw new Error('PNG DPI is invalid');
  }
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error('SVG dimensions are invalid');
  }
  const dimensions = {
    width: Math.max(1, Math.ceil(width * dpi / cssPixelsPerInch)),
    height: Math.max(1, Math.ceil(height * dpi / cssPixelsPerInch))
  };
  validateRasterDimensions(dimensions.width, dimensions.height);
  return dimensions;
}

export function validateRasterDimensions(width: number | undefined, height: number | undefined, maxPixels = maxPngPixels): void {
  if (width === undefined || height === undefined) {
    return;
  }
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error('SVG dimensions are invalid');
  }
  if (width > maxRasterDimension || height > maxRasterDimension || Math.ceil(width) * Math.ceil(height) > maxPixels) {
    throw new Error(`Diagram is too large to rasterize at full resolution (${Math.ceil(width)} × ${Math.ceil(height)}). Export as SVG to preserve detail.`);
  }
}

export function svgDimensions(svg: string): { width?: number; height?: number } {
  const documentSvg = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const root = documentSvg.documentElement;
  const width = svgLengthToPixels(root.getAttribute('width'));
  const height = svgLengthToPixels(root.getAttribute('height'));
  if (width !== undefined && height !== undefined) {
    return { width, height };
  }
  const viewBox = root.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number);
  return {
    width: width ?? (viewBox?.length === 4 && Number.isFinite(viewBox[2]) ? viewBox[2] : undefined),
    height: height ?? (viewBox?.length === 4 && Number.isFinite(viewBox[3]) ? viewBox[3] : undefined)
  };
}

export function svgLengthToPixels(value: string | null): number | undefined {
  if (value === null) {
    return undefined;
  }
  const match = /^\s*([0-9.]+)\s*(px|pt|in|cm|mm)?\s*$/.exec(value);
  if (match === null) {
    return undefined;
  }
  const amount = Number(match[1]);
  if (!Number.isFinite(amount)) {
    return undefined;
  }
  const unit = match[2] ?? 'px';
  if (unit === 'pt') {
    return amount * 96 / 72;
  }
  if (unit === 'in') {
    return amount * 96;
  }
  if (unit === 'cm') {
    return amount * 96 / 2.54;
  }
  if (unit === 'mm') {
    return amount * 96 / 25.4;
  }
  return amount;
}
