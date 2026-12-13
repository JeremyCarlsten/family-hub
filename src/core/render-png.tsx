import { ImageResponse } from 'next/og';
import { PNG } from 'pngjs';
import type { DashboardContent } from './dashboard';
import { DashboardView } from './render-html';

export interface ImageSpec {
  /** Physical pixel size of the screen as mounted in its normal (portrait) orientation. */
  width: number;
  height: number;
  orientation: 'portrait' | 'landscape';
  grayLevels: number;
}

/** The size the picture is drawn at: the Device as it is viewed, turned for landscape. */
export function viewedSize(spec: ImageSpec): { width: number; height: number; wide: boolean } {
  const [width, height] = spec.orientation === 'landscape' ? [spec.height, spec.width] : [spec.width, spec.height];
  return { width, height, wide: width > height };
}

/**
 * Render a Dashboard as a grayscale PNG for e-ink: laid out at the orientation it is viewed in,
 * dithered to the screen's gray levels, and rotated back to the screen's physical pixel order.
 */
export async function renderDashboardPng(content: DashboardContent, spec: ImageSpec): Promise<Buffer> {
  const landscape = spec.orientation === 'landscape';
  const { width: layoutW, height: layoutH, wide } = viewedSize(spec);
  const response = new ImageResponse(<DashboardView content={content} room={{ wide, height: layoutH }} />, { width: layoutW, height: layoutH });
  const color = PNG.sync.read(Buffer.from(await response.arrayBuffer()));

  const gray = ditherToGray(color, spec.grayLevels);
  const out = new PNG({ width: spec.width, height: spec.height, colorType: 0 });
  for (let y = 0; y < layoutH; y++) {
    for (let x = 0; x < layoutW; x++) {
      // Landscape layouts are rotated 90° clockwise onto the portrait panel.
      const [px, py] = landscape ? [spec.width - 1 - y, x] : [x, y];
      const v = gray[y * layoutW + x];
      const o = (py * spec.width + px) * 4;
      out.data[o] = out.data[o + 1] = out.data[o + 2] = v;
      out.data[o + 3] = 255;
    }
  }
  return PNG.sync.write(out, { colorType: 0 });
}

/** Luminance over white, Floyd–Steinberg dithered to `levels` evenly spaced grays. */
function ditherToGray(img: PNG, levels: number): Uint8Array {
  const { width, height, data } = img;
  const lum = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const a = data[i * 4 + 3] / 255;
    const l = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
    lum[i] = l * a + 255 * (1 - a);
  }
  const step = 255 / (levels - 1);
  const out = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const old = Math.min(255, Math.max(0, lum[i]));
      const q = Math.round(old / step) * step;
      out[i] = Math.round(q);
      const err = old - q;
      if (x + 1 < width) lum[i + 1] += (err * 7) / 16;
      if (y + 1 < height) {
        if (x > 0) lum[i + width - 1] += (err * 3) / 16;
        lum[i + width] += (err * 5) / 16;
        if (x + 1 < width) lum[i + width + 1] += err / 16;
      }
    }
  }
  return out;
}
