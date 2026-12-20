/**
 * Screenshots for the agent: it looks at its own work.
 *
 * The agent edits the code and, until now, said "done" without seeing the page.
 * Here it asks for a picture of the page as the designer sees it now, after hot
 * reload: the CLI asks the toolbar, the toolbar draws the page itself
 * (`src/react/screen-capture.ts`) and sends the PNG back. The picture comes from
 * the designer's own tab, so it has their login, data and state; no browser of
 * Ilse's own, nothing installed.
 *
 * Off switch: `ILSE_SCREENSHOT=0`.
 */

import { randomBytes } from 'node:crypto';

export interface ScreenRequest {
  /** The annotation whose element to show (the toolbar knows where it is now) */
  annotationId?: string;
  /** Or any element, by CSS selector */
  selector?: string;
  /** The visible part of the page instead of one element */
  viewport?: boolean;
}

export interface ScreenShot {
  png: Buffer;
  width: number;
  height: number;
  /** What the picture shows, in the toolbar's words ("element", "viewport", why it fell back) */
  note: string;
}

export type ScreenResult = { ok: true; shot: ScreenShot } | { ok: false; error: string };

/** A picture bigger than this is not a screenshot the toolbar made */
const MAX_BYTES = 8 * 1024 * 1024;
/** Drawing the page takes ~1 s; settling after hot reload up to 3 s */
export const SCREEN_TIMEOUT_MS = 15_000;

export function screenshotsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.ILSE_SCREENSHOT !== '0';
}

interface Pending { resolve: (r: ScreenResult) => void; timer: ReturnType<typeof setTimeout>; waiting: number; second?: ScreenResult }
const pending = new Map<string, Pending>();

export interface ScreenTransport {
  /** Sends to every toolbar tab; returns how many got it */
  send: (msg: Record<string, unknown>) => number;
}

/**
 * Ask the toolbar for a picture. Resolves with the first tab that has what was asked; another page's
 * picture (`miss`) or an error counts only when no other tab does better.
 */
export function requestScreenshot(req: ScreenRequest, transport: ScreenTransport, timeoutMs = SCREEN_TIMEOUT_MS): Promise<ScreenResult> {
  const id = randomBytes(6).toString('hex');
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      const second = pending.get(id)?.second;
      pending.delete(id);
      resolve(second ?? { ok: false, error: 'The page did not answer in time (is the app open in the browser with the Ilse toolbar?)' });
    }, timeoutMs);
    const entry: Pending = { resolve, timer, waiting: 1 };
    pending.set(id, entry);
    const sent = transport.send({
      type: 'screenshot_request', id,
      ...(req.annotationId ? { annotationId: req.annotationId } : {}),
      ...(req.selector ? { selector: req.selector } : {}),
      ...(req.viewport ? { viewport: true } : {}),
    });
    entry.waiting = sent;
    if (sent === 0) {
      clearTimeout(timer);
      pending.delete(id);
      resolve({ ok: false, error: 'No browser tab has the Ilse toolbar open, so there is no page to look at' });
    }
  });
}

/** The toolbar's answer (`{ type: 'screenshot', id, dataUrl?, width?, height?, note?, miss?, error? }`). */
export function receiveScreenshot(msg: Record<string, unknown>): boolean {
  const id = typeof msg.id === 'string' ? msg.id : '';
  const waiting = pending.get(id);
  if (!waiting) return false; // late, or another tab already answered
  const result = parseShot(msg);
  if ((msg.miss === true || !result.ok) && --waiting.waiting > 0) {
    if (!waiting.second?.ok) waiting.second = result;
    return true;
  }
  pending.delete(id);
  clearTimeout(waiting.timer);
  waiting.resolve(result.ok ? result : waiting.second ?? result);
  return true;
}

export function parseShot(msg: Record<string, unknown>): ScreenResult {
  if (typeof msg.error === 'string') return { ok: false, error: msg.error.slice(0, 300) };
  const url = typeof msg.dataUrl === 'string' ? msg.dataUrl : '';
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(url);
  if (!m) return { ok: false, error: 'The page sent something that is not a PNG' };
  const png = Buffer.from(m[1], 'base64');
  if (png.length === 0 || png.length > MAX_BYTES) return { ok: false, error: 'The picture was empty or too large' };
  const width = Number(msg.width), height = Number(msg.height);
  return {
    ok: true,
    shot: {
      png,
      width: Number.isFinite(width) ? Math.round(width) : 0,
      height: Number.isFinite(height) ? Math.round(height) : 0,
      note: typeof msg.note === 'string' ? msg.note.slice(0, 200) : '',
    },
  };
}

/** Pending requests (tests) */
export function pendingScreenshots(): number {
  return pending.size;
}

// ── The spawned agent's access ──────────────────────────────────────────────
//
// The agent Ilse runs gets one MCP server: this screenshot tool alone, on the
// running `ilse`, with a token made for that run. Not the user's ~/.ilse/token:
// it would sit in the process list, and it opens every Ilse tool.

const runTokens = new Set<string>();

export function mintRunToken(): string {
  const token = `ilse_run_${randomBytes(18).toString('hex')}`;
  runTokens.add(token);
  return token;
}

export function revokeRunToken(token: string): void {
  runTokens.delete(token);
}

export function isRunToken(header: string | undefined): boolean {
  const got = header?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim() ?? '';
  return got.length > 0 && runTokens.has(got);
}
