/**
 * The page drawn as a PNG, for the agent to look at its own work
 * (`src/bridge/screen.ts` asks, this answers).
 *
 * Why modern-screenshot and not html2canvas: html2canvas re-implements CSS and
 * chokes on Tailwind 4's oklch colours (see `sketch.ts`). modern-screenshot
 * clones the DOM into an SVG <foreignObject> and lets the browser itself paint
 * it, so whatever the browser renders — oklch, color-mix, custom properties —
 * comes out as the designer sees it. No permission prompt, unlike getDisplayMedia.
 *
 * Geometry is pure and tested; the DOM part only runs in the browser.
 */

import { domToCanvas } from 'modern-screenshot';

export interface Box { x: number; y: number; width: number; height: number }

/** Claude reads images up to ~1568 px on the long side; more is scaled down and wastes tokens */
export const MAX_SIDE = 1568;
/** Ilse's own UI never shows in the picture */
const ILSE_UI = '[data-ilse-toolbar],[data-ilse-marker]';
const OUTLINE = '#FF6C03';

/** Pixels per CSS pixel: sharp on retina, never past the long-side cap */
export function pickScale(width: number, height: number, dpr: number, maxSide = MAX_SIDE): number {
  const long = Math.max(width, height, 1);
  return Math.max(0.25, Math.min(dpr || 1, 2, maxSide / long));
}

/**
 * How much around the element to show, in page coordinates. A button alone says
 * little about whether it sits right: keep a margin of the page around it (half
 * its size, 48–240 px), clamped to the page.
 */
export function contextCrop(target: Box, page: { width: number; height: number }): Box {
  const pad = Math.min(240, Math.max(48, Math.max(target.width, target.height) * 0.5));
  const x = Math.max(0, target.x - pad);
  const y = Math.max(0, target.y - pad);
  return {
    x, y,
    width: Math.min(page.width, target.x + target.width + pad) - x,
    height: Math.min(page.height, target.y + target.height + pad) - y,
  };
}

/** The target's box inside the cropped picture, in its pixels */
export function outlineBox(target: Box, crop: Box, scale: number): Box {
  return {
    x: (target.x - crop.x) * scale,
    y: (target.y - crop.y) * scale,
    width: target.width * scale,
    height: target.height * scale,
  };
}

/** Browsers refuse canvases past ~16k px on a side: the whole page drawn must fit */
export const MAX_CANVAS = 16_000;

// ── Browser ─────────────────────────────────────────────────────────────────

export interface Capture { dataUrl: string; width: number; height: number; note: string }

const boxOf = (el: Element): Box => {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, width: r.width, height: r.height };
};

const isIlseUi = (node: Node): boolean => node instanceof Element && node.matches(ILSE_UI);

/**
 * Waits for hot reload to finish painting: until the app's DOM has been quiet a
 * moment (or a few seconds passed), then fonts and two frames.
 */
export async function settle(quietMs = 300, maxMs = 3000): Promise<void> {
  await new Promise<void>((resolve) => {
    let quiet: ReturnType<typeof setTimeout>;
    const done = () => { observer.disconnect(); clearTimeout(quiet); clearTimeout(cap); resolve(); };
    const observer = new MutationObserver((records) => {
      if (records.every(r => (r.target instanceof Element ? r.target : r.target.parentElement)?.closest(ILSE_UI))) return;
      clearTimeout(quiet);
      quiet = setTimeout(done, quietMs);
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true });
    quiet = setTimeout(done, quietMs);
    const cap = setTimeout(done, maxMs);
  });
  try { await document.fonts?.ready; } catch { /* drawing still works */ }
  // A tab in the background gets no animation frames: waiting for one would never end
  if (!document.hidden) await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
}

async function draw(node: Element, scale: number): Promise<HTMLCanvasElement> {
  const bg = getComputedStyle(document.body).backgroundColor;
  return domToCanvas(node, {
    scale,
    filter: (n) => !isIlseUi(n),
    // A transparent element shows as black in some viewers: paint the page's own background
    backgroundColor: bg && bg !== 'rgba(0, 0, 0, 0)' ? bg : '#ffffff',
    timeout: 8000,
  });
}

/** Draws the whole page and keeps `crop` (page coordinates) of it */
async function drawCrop(crop: Box, page: { width: number; height: number }, dpr: number): Promise<{ canvas: HTMLCanvasElement; scale: number }> {
  const scale = Math.min(pickScale(crop.width, crop.height, dpr), MAX_CANVAS / Math.max(page.width, page.height, 1));
  const whole = await draw(document.documentElement, scale);
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(crop.width * scale));
  out.height = Math.max(1, Math.round(crop.height * scale));
  out.getContext('2d')!.drawImage(whole, crop.x * scale, crop.y * scale, crop.width * scale, crop.height * scale, 0, 0, out.width, out.height);
  return { canvas: out, scale };
}

/** One element with a margin of the page around it, outlined; or the visible page */
export async function captureForAgent(target: Element | null, opts: { viewport?: boolean; why?: string } = {}): Promise<Capture> {
  await settle();
  const vp = { width: window.innerWidth, height: window.innerHeight };
  const dpr = window.devicePixelRatio || 1;
  const root = document.documentElement;
  const page = { width: root.scrollWidth, height: root.scrollHeight };
  // Drawing a very long page whole to keep a piece of it is slow; refuse
  const tooLong = page.height > 20_000;

  if (opts.viewport || !target) {
    if (tooLong) throw new Error('The page is too long to draw; ask for an element (annotationId or selector)');
    const { canvas } = await drawCrop({ x: window.scrollX, y: window.scrollY, width: vp.width, height: vp.height }, page, dpr);
    return { dataUrl: canvas.toDataURL('image/png'), width: canvas.width, height: canvas.height, note: opts.why ?? `The visible part of the page at ${vp.width}×${vp.height}` };
  }

  if (tooLong) {
    // The element alone, without the page around it
    const box = boxOf(target);
    const canvas = await draw(target, pickScale(box.width, box.height, dpr));
    return { dataUrl: canvas.toDataURL('image/png'), width: canvas.width, height: canvas.height, note: `The element alone, window ${vp.width}×${vp.height}` };
  }

  const r = boxOf(target);
  const onPage = { x: r.x + window.scrollX, y: r.y + window.scrollY, width: r.width, height: r.height };
  const crop = contextCrop(onPage, page);
  const { canvas, scale } = await drawCrop(crop, page, dpr);
  const o = outlineBox(onPage, crop, scale);
  const ctx = canvas.getContext('2d')!;
  const w = Math.max(2, Math.round(2 * scale));
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = w;
  // Just outside the element, so the outline never covers its own edge
  ctx.strokeRect(o.x - w, o.y - w, o.width + w * 2, o.height + w * 2);
  return { dataUrl: canvas.toDataURL('image/png'), width: canvas.width, height: canvas.height, note: `The element (outlined in orange) and the page around it, window ${vp.width}×${vp.height}` };
}
