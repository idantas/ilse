import { describe, it, expect } from 'vitest';
import { countsAsRepaint, regionRepainted, sameText, isStylesheet, isStyleNode, remember, INPUT_QUIET_MS } from '../repaint-watch.js';

describe('countsAsRepaint — did the app repaint, not Ilse', () => {
  it('the app re-rendering counts', () => {
    expect(countsAsRepaint({ type: 'childList', targetIsIlse: false, nodesAllIlse: false })).toBe(true);
    expect(countsAsRepaint({ type: 'attributes', targetIsIlse: false, attributeName: 'class' })).toBe(true);
    expect(countsAsRepaint({ type: 'characterData', targetIsIlse: false })).toBe(true);
  });

  it("Ilse's own nodes never count: a draft removed, the toolbar, its markers", () => {
    expect(countsAsRepaint({ type: 'childList', targetIsIlse: false, nodesAllIlse: true })).toBe(false);
    expect(countsAsRepaint({ type: 'childList', targetIsIlse: true, nodesAllIlse: false })).toBe(false);
    expect(countsAsRepaint({ type: 'attributes', targetIsIlse: false, attributeName: 'data-ilse-pixel-target' })).toBe(false);
  });
});

describe('countsAsRepaint — style and other attributes (the false "reload" bubble)', () => {
  it('an inline style or another attribute the code changed counts, away from the designer\'s input', () => {
    expect(countsAsRepaint({ type: 'attributes', targetIsIlse: false, attributeName: 'style', sinceInputMs: Infinity })).toBe(true);
    expect(countsAsRepaint({ type: 'attributes', targetIsIlse: false, attributeName: 'src', sinceInputMs: INPUT_QUIET_MS + 1 })).toBe(true);
  });

  it("Ilse's previews while the designer drags or edits don't", () => {
    expect(countsAsRepaint({ type: 'attributes', targetIsIlse: false, attributeName: 'style', sinceInputMs: 200 })).toBe(false);
    expect(countsAsRepaint({ type: 'attributes', targetIsIlse: false, attributeName: 'data-state', sinceInputMs: 200 })).toBe(false);
  });

  it("Ilse clearing its own preview doesn't, whenever it happens", () => {
    expect(countsAsRepaint({ type: 'attributes', targetIsIlse: false, attributeName: 'style', sinceInputMs: Infinity, ilseStyle: true })).toBe(false);
  });

  it('a class change still counts as before, even right after input', () => {
    expect(countsAsRepaint({ type: 'attributes', targetIsIlse: false, attributeName: 'class', sinceInputMs: 0 })).toBe(true);
  });
});

describe('stylesheets — a CSS change shows through <head>', () => {
  it('knows a stylesheet file', () => {
    for (const f of ['globals.css', 'card.module.css', 'theme.scss', 'a.sass', 'b.less', 'c.styl', 'd.pcss']) expect(isStylesheet(f)).toBe(true);
    for (const f of ['Card.tsx', 'page.jsx', 'styles.ts', 'css.js']) expect(isStylesheet(f)).toBe(false);
  });

  it('knows a stylesheet node', () => {
    expect(isStyleNode({ nodeName: 'STYLE' })).toBe(true);
    expect(isStyleNode({ nodeName: 'LINK', getAttribute: () => 'stylesheet' })).toBe(true);
    expect(isStyleNode({ nodeName: 'LINK', getAttribute: () => 'preload' })).toBe(false);
    expect(isStyleNode({ nodeName: 'SCRIPT' })).toBe(false);
    expect(isStyleNode(null)).toBe(false);
  });
});

describe('remember — what a long run still needs', () => {
  it('a page animating other nodes does not push the run\'s own change out', () => {
    const seen = new Map<string, number>();
    remember(seen, 'card', 100);
    for (let i = 0; i < 5000; i++) remember(seen, 'carousel', 101 + i);
    expect(seen.get('card')).toBe(100);
    expect(regionRepainted([{ contains: (n: string) => n === 'card', isConnected: true }], seen, 50)).toBe(true);
  });

  it('drops changes older than the keep window, and past the cap', () => {
    const seen = new Map<string, number>();
    remember(seen, 'old', 0, 1000);
    remember(seen, 'new', 2000, 1000);
    expect([...seen.keys()]).toEqual(['new']);
    const capped = new Map<string, number>();
    for (let i = 0; i < 5; i++) remember(capped, `n${i}`, i, 1e9, 3);
    expect([...capped.keys()]).toEqual(['n2', 'n3', 'n4']);
  });
});

describe('regionRepainted — only the annotated region counts', () => {
  const region = (inside: unknown[], isConnected = true) => ({ contains: (n: unknown) => inside.includes(n), isConnected });
  const card = {}, elsewhere = {};

  it('a change inside the region after the run began counts', () => {
    expect(regionRepainted([region([card])], [{ at: 20, target: card }], 10)).toBe(true);
  });

  it('a page changing on its own elsewhere does not (scrambled text, a carousel)', () => {
    expect(regionRepainted([region([card])], [{ at: 20, target: elsewhere }], 10)).toBe(false);
  });

  it('a change before the run does not', () => {
    expect(regionRepainted([region([card])], [{ at: 5, target: card }], 10)).toBe(false);
  });

  it('a region that left the page was replaced by a re-render', () => {
    expect(regionRepainted([region([], false)], [], 10)).toBe(true);
  });
});

describe('sameText', () => {
  it('ignores line breaks and indentation', () => {
    expect(sameText('Mude no seu browser\nO código acompanha', '  Mude no seu browser\n      O código acompanha ')).toBe(true);
    expect(sameText('Mude no seu browser.', 'Mude no seu browser')).toBe(false);
  });
});
