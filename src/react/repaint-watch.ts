/**
 * Did the page show the change? After a change lands in the code, the dev server
 * usually repaints the page (HMR / Fast Refresh). Some parts don't: a server-rendered
 * component, a page outside the bundler's reach, a module that can't hot-swap and
 * stays stale until a reload. The toolbar can't ask the framework, so it watches the
 * page: any change to the app's own DOM after the code changed counts as a repaint.
 * Ilse's own nodes (toolbar, drafts, previews, markers) and its own attributes don't.
 */

/** What counts of a MutationRecord, as plain data (testable without a DOM) */
export interface MutationLike {
  type: 'childList' | 'attributes' | 'characterData';
  /** Inside Ilse's own UI or one of its copies */
  targetIsIlse: boolean;
  attributeName?: string | null;
  /** childList: whether every added/removed node is one of Ilse's */
  nodesAllIlse?: boolean;
  /** attributes: ms since the designer last pressed, dragged or typed (Infinity: never) */
  sinceInputMs?: number;
  /** style: the value Ilse itself last wrote there (its preview going away), not the app's */
  ilseStyle?: boolean;
}

/**
 * Ilse's previews write `style` (and toggle attributes) on the app's own elements while the
 * designer works: a drag, a panel edit, a fix shown on the page. Those follow the designer's
 * input; a repaint from the code doesn't. So `style` and other attributes count only away from it
 */
export const INPUT_QUIET_MS = 1500;

export function countsAsRepaint(m: MutationLike): boolean {
  if (m.targetIsIlse) return false;
  if (m.type === 'childList') return !m.nodesAllIlse;
  if (m.type === 'attributes') {
    const name = m.attributeName ?? '';
    if (!name || name.startsWith('data-ilse')) return false;
    if (name === 'class') return true;
    if (name === 'style' && m.ilseStyle) return false;
    return (m.sinceInputMs ?? Infinity) > INPUT_QUIET_MS;
  }
  return true;
}

/** A change to these files reaches the page through the stylesheets in <head>, not the DOM */
export function isStylesheet(file: string): boolean {
  return /\.(css|scss|sass|less|styl|pcss)$/i.test(file);
}

/** The <head> nodes whose change is a stylesheet being swapped (HMR) */
export function isStyleNode(node: { nodeName: string; getAttribute?: (n: string) => string | null } | null): boolean {
  if (!node) return false;
  const name = node.nodeName.toUpperCase();
  if (name === 'STYLE') return true;
  return name === 'LINK' && /stylesheet/i.test(node.getAttribute?.('rel') ?? '');
}

/** How long a repaint may take: Fast Refresh is ~100 ms, a server component's refetch a few seconds */
export const REPAINT_WAIT_MS = 6000;

const ILSE_NODE = '[data-ilse-toolbar],[data-ilse-draft],[data-ilse-variant-for],[data-ilse-placeholder],[data-ilse-marker]';

function isIlse(node: Node): boolean {
  const el = node instanceof Element ? node : node.parentElement;
  return !!el?.closest(ILSE_NODE);
}

/**
 * Did the region repaint since `since`? Only changes inside it count: a page that
 * changes on its own elsewhere (scrambled text, a carousel, live data) must not pass
 * for the change showing. A region that left the page was replaced by a re-render.
 */
export function regionRepainted<N>(regions: Array<{ contains: (n: N) => boolean; isConnected: boolean }>, seen: Iterable<{ at: number; target: N }> | Map<N, number>, since: number): boolean {
  if (regions.some(r => !r.isConnected)) return true;
  const hit = (target: N, at: number) => at > since && regions.some(r => r.contains(target));
  if (seen instanceof Map) { for (const [target, at] of seen) if (hit(target, at)) return true; return false; }
  for (const m of seen) if (hit(m.target, m.at)) return true;
  return false;
}

/**
 * How long changes are kept: a stand-in waits up to 10 minutes for its repaint, and a run's
 * start can be minutes before the code changed. One entry per changed node (its last change),
 * so a page that animates the same nodes all the time doesn't push the run's own repaint out
 */
export const KEEP_MS = 15 * 60_000;
const KEEP_MAX = 20_000;

/** Last change per node, oldest first; drops what's older than `keepMs` or past `max` */
export function remember<N>(seen: Map<N, number>, target: N, at: number, keepMs = KEEP_MS, max = KEEP_MAX): void {
  seen.delete(target);
  seen.set(target, at);
  for (const [n, t] of seen) {
    if (t >= at - keepMs && seen.size <= max) break;
    seen.delete(n);
  }
}

/** Ilse's own last write to an element's `style` (see `ilseWroteStyle`) */
const ilseStyles = new WeakMap<Element, string>();

/** Call after Ilse writes an app element's `style` outside the designer's input (a preview cleared) */
export function ilseWroteStyle(el: Element): void {
  ilseStyles.set(el, el.getAttribute('style') ?? '');
}

/**
 * Starts watching the page. `last()`: when the app's DOM last changed (0: not since start);
 * `repaintedIn(regions, since)`: whether it changed inside those regions since then;
 * `stylesSince(since)`: whether a stylesheet in <head> changed since then.
 */
export function watchRepaints(): { last: () => number; repaintedIn: (regions: Element[], since: number) => boolean; stylesSince: (since: number) => boolean; stop: () => void } {
  let at = 0;
  let stylesAt = 0;
  let inputAt = 0;
  const seen = new Map<Node, number>();
  const onInput = () => { inputAt = Date.now(); };
  const inputs = ['pointerdown', 'pointermove', 'pointerup', 'keydown', 'input', 'wheel'] as const;
  // A move only counts while pressed (a drag); hovering alone doesn't write styles that last
  const onMove = (e: PointerEvent) => { if (e.buttons) onInput(); };
  for (const t of inputs) window.addEventListener(t, (t === 'pointermove' ? onMove : onInput) as EventListener, { capture: true, passive: true });
  const observer = new MutationObserver(records => {
    for (const r of records) {
      const nodes = [...Array.from(r.addedNodes), ...Array.from(r.removedNodes)];
      const target = r.target;
      const el = target instanceof Element ? target : null;
      const like: MutationLike = {
        type: r.type,
        targetIsIlse: isIlse(target),
        attributeName: r.attributeName,
        nodesAllIlse: nodes.length > 0 && nodes.every(n => n instanceof Element ? n.matches(ILSE_NODE) || isIlse(n) : false),
        sinceInputMs: inputAt ? Date.now() - inputAt : Infinity,
        ilseStyle: r.attributeName === 'style' && !!el && ilseStyles.get(el) === (el.getAttribute('style') ?? ''),
      };
      if (!countsAsRepaint(like)) continue;
      at = Date.now();
      remember(seen, target, at);
    }
  });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true });
  // Stylesheets: a CSS change swaps a <style>/<link> in <head> and leaves the body as it was
  const styles = new MutationObserver(records => {
    for (const r of records) {
      const owner = r.target.nodeType === 3 ? r.target.parentNode : r.target;
      const touched = [owner, ...Array.from(r.addedNodes), ...Array.from(r.removedNodes)] as Array<Element | null>;
      if (touched.some(n => isStyleNode(n))) stylesAt = Date.now();
    }
  });
  styles.observe(document.head, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['href', 'media', 'disabled'] });
  return {
    last: () => at,
    repaintedIn: (regions, since) => regionRepainted(regions, seen, since),
    stylesSince: since => stylesAt > since,
    stop: () => {
      observer.disconnect();
      styles.disconnect();
      for (const t of inputs) window.removeEventListener(t, (t === 'pointermove' ? onMove : onInput) as EventListener, { capture: true });
    },
  };
}

/** Whitespace-insensitive: the browser's line breaks and the JSX's indentation differ */
export function sameText(a: string, b: string): boolean {
  const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
  return norm(a) === norm(b);
}

/**
 * Asks the framework to re-render the page without a reload, keeping its state. Next's App
 * Router exposes its router on `window.next` (dev and prod); a server component that didn't
 * pick up the change usually shows it after this. False when there's no such router.
 */
export function softRefresh(): boolean {
  const router = (window as unknown as { next?: { router?: { refresh?: () => void } } }).next?.router;
  if (typeof router?.refresh !== 'function') return false;
  try { router.refresh(); return true; } catch { return false; }
}
