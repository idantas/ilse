import { describe, it, expect } from 'vitest';
import { inflateSync } from 'node:zlib';
import { stripVTControlCharacters } from 'node:util';
import { LEAF, LEAF_PNG, leafLines, showsImages, banner, wrap } from '../banner.js';

const TAGLINE = 'Refine the interface in your browser. Your agent takes it to the code.';

describe('start-up banner', () => {
  it('draws the leaf and the dot, two columns per unit', () => {
    expect(LEAF).toHaveLength(6);
    expect(leafLines(false).map(l => l.replace(/(.)./g, '$1').replace(/█/g, '#'))).toEqual(LEAF);
  });

  it('the image is the same grid', () => {
    const png = Buffer.from(LEAF_PNG, 'base64');
    const size = png.readUInt32BE(16), unit = size / 8, stride = 1 + size / 8;
    const idat = png.indexOf('IDAT');
    const raw = inflateSync(png.subarray(idat + 4, idat + 4 + png.readUInt32BE(idat - 4)));
    const grid = LEAF.map((_, r) => Array.from({ length: 8 }, (_, c) => {
      const x = (c + 0.5) * unit, y = (r + 0.5) * unit;
      return raw[y * stride + 1 + (x >> 3)] & (0x80 >> (x & 7)) ? '#' : ' ';
    }).join(''));
    expect(grid).toEqual(LEAF);
  });

  it('sends the image only to terminals that show it', () => {
    expect(showsImages({ TERM_PROGRAM: 'WarpTerminal' }, true)).toBe(true);
    expect(showsImages({ TERM: 'xterm-kitty' }, true)).toBe(true);
    expect(showsImages({ TERM_PROGRAM: 'Apple_Terminal' }, true)).toBe(false);
    expect(showsImages({ TERM_PROGRAM: 'WarpTerminal', TMUX: '1' }, true)).toBe(false);
    expect(showsImages({ TERM_PROGRAM: 'WarpTerminal' }, false)).toBe(false);
  });

  it('with the image: 3 lines, the text beside it', () => {
    const lines = banner('0.14.0', TAGLINE, 80, { TERM_PROGRAM: 'WarpTerminal' }, true);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain('c=9,r=3;');
    expect(lines.join('')).toContain('0.14.0');
    expect(lines.slice(1).filter(Boolean).every(l => l.startsWith('\x1b[15G'))).toBe(true);
  });

  it('keeps the whole tagline when it takes more lines than the image', () => {
    const text = banner('0.14.0', TAGLINE, 42, { TERM_PROGRAM: 'WarpTerminal' }, true).join(' ');
    for (const word of TAGLINE.split(' ')) expect(text).toContain(word);
  });

  it('never prints a line wider than the terminal', () => {
    for (const columns of [20, 30, 50, 60, 80, 200]) {
      for (const line of banner('0.14.0', TAGLINE, columns, {}, false)) expect(stripVTControlCharacters(line).length).toBeLessThan(columns);
    }
  });

  it('wraps between words', () => {
    expect(wrap('one two three', 7)).toEqual(['one two', 'three']);
  });
});
