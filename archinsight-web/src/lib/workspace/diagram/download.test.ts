// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import {
  fileNameWithExtension,
  sanitizeFileName,
  svgToPngBlob
} from './download';
import {
  pngExportDpi,
  rasterDimensionsAtDpi,
  svgDimensions,
  svgLengthToPixels,
  validateRasterDimensions
} from '@archinsight/workbench/diagram-raster';

describe('diagram downloads', () => {
  it('sanitizes platform-invalid names and replaces the prior extension', () => {
    expect(sanitizeFileName('  Domain: Context?.ai  ')).toBe('Domain- Context-.ai');
    expect(fileNameWithExtension('Domain: Context.ai', '.svg')).toBe('Domain- Context.svg');
    expect(fileNameWithExtension('report.aiq', '.csv')).toBe('report.csv');
    expect(fileNameWithExtension('architecture.svg', '.html')).toBe('architecture.html');
    expect(fileNameWithExtension('   ', '.dot')).toBe('untitled.dot');
  });

  it('converts supported SVG lengths to pixels', () => {
    expect(svgLengthToPixels('72pt')).toBe(96);
    expect(svgLengthToPixels('2.54cm')).toBeCloseTo(96);
    expect(svgLengthToPixels('1in')).toBe(96);
    expect(svgLengthToPixels('50%')).toBeUndefined();
  });

  it('prefers explicit dimensions and falls back to the viewBox', () => {
    expect(svgDimensions('<svg width="640" height="480" viewBox="0 0 10 10"/>')).toEqual({
      width: 640, height: 480
    });
    expect(svgDimensions('<svg viewBox="0 0 1200 800"/>')).toEqual({ width: 1200, height: 800 });
  });

  it('rasterizes exported diagrams at the historical 200 DPI', () => {
    expect(pngExportDpi).toBe(200);
    expect(rasterDimensionsAtDpi(180, 75)).toEqual({ width: 375, height: 157 });
  });

  it('scales both axes when the longest side would exceed the canvas dimension limit', () => {
    expect(rasterDimensionsAtDpi(4096, 1024)).toEqual({ width: 8192, height: 2048 });
  });

  it('rejects invalid or excessively large raster targets', () => {
    expect(() => validateRasterDimensions(0, 100)).toThrow('invalid');
    expect(() => validateRasterDimensions(9000, 100)).toThrow('too large');
    expect(() => validateRasterDimensions(5000, 5000)).toThrow('too large');
    expect(() => validateRasterDimensions(undefined, undefined)).not.toThrow();
  });

  it.each([[120, 80], [3399, 1277]])('creates a PNG with inline icons from a %i × %i SVG', async (width, height) => {
    let sourceBlob: Blob | undefined;
    const createObjectUrl = vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
      if (!(blob instanceof Blob)) throw new TypeError('Expected SVG Blob');
      sourceBlob = blob;
      return 'blob:technology-icon';
    });
    const revokeObjectUrl = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const drawImage = vi.fn();
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
    const png = new Blob(['png-with-icon'], { type: 'image/png' });
    const toBlob = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob')
      .mockImplementation((callback) => callback(png));
    class LoadedImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      naturalWidth = width;
      naturalHeight = height;
      set src(_value: string) { queueMicrotask(() => this.onload?.()); }
    }
    vi.stubGlobal('Image', LoadedImage);

    const svg = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg"><g class="technology-icon" pointer-events="none"><svg viewBox="0 0 10 10" color="#f4f4f4"><path fill="currentColor" d="M0 0h10v10z"/></svg></g></svg>`;
    try {
      await expect(svgToPngBlob(svg)).resolves.toBe(png);
      expect(await sourceBlob?.text()).toContain('class="technology-icon"');
      expect(drawImage).toHaveBeenCalledOnce();
      const [, , , outputWidth, outputHeight] = drawImage.mock.calls[0]!;
      if (width === 120) {
        expect([outputWidth, outputHeight]).toEqual([250, 167]);
      } else {
        expect(outputWidth).toBeGreaterThan(width);
        expect(outputWidth * outputHeight).toBeLessThanOrEqual(16_777_216);
        expect(outputWidth / outputHeight).toBeCloseTo(width / height, 2);
      }
      expect(createObjectUrl).toHaveBeenCalledOnce();
      expect(revokeObjectUrl).toHaveBeenCalledWith('blob:technology-icon');
    } finally {
      vi.unstubAllGlobals();
      createObjectUrl.mockRestore();
      revokeObjectUrl.mockRestore();
      getContext.mockRestore();
      toBlob.mockRestore();
    }
  });
});
