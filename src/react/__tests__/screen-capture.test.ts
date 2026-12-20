import { describe, it, expect } from 'vitest';
import { pickScale, contextCrop, outlineBox, MAX_SIDE } from '../screen-capture.js';

const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

describe('screen capture geometry', () => {
  it('scale: sharp on retina, capped at 2 and at the long side', () => {
    expect(pickScale(300, 100, 2)).toBe(2);
    expect(pickScale(300, 100, 3)).toBe(2);
    expect(pickScale(1280, 800, 2)).toBeCloseTo(MAX_SIDE / 1280);
    expect(pickScale(100000, 10, 1)).toBe(0.25);
    expect(pickScale(300, 100, 0)).toBe(1);
  });

  it('keeps a margin of the page around the element, clamped to the page', () => {
    expect(contextCrop(box(300, 300, 80, 32), { width: 1280, height: 3000 })).toEqual(box(252, 252, 176, 128));
    expect(contextCrop(box(0, 10, 600, 400), { width: 1280, height: 3000 })).toEqual(box(0, 0, 840, 650));
    const big = contextCrop(box(100, 100, 1000, 1000), { width: 1280, height: 3000 });
    expect(big.x).toBe(0);
    expect(big.width).toBe(1280);
  });

  it('outline lands in the picture\'s pixels', () => {
    expect(outlineBox(box(110, 120, 50, 20), box(100, 100, 300, 200), 2)).toEqual(box(20, 40, 100, 40));
  });
});
