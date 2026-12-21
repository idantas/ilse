/**
 * "What's new in 0.x": said once in the toolbar after an update.
 * One short summary per version, written at release time (see the release checklist);
 * a version without one says nothing. The full notes stay on the site.
 */
export const WHATS_NEW: Record<string, { pt: string; en: string }> = {
  '0.14.0': {
    pt: 'O agente agora confere o próprio trabalho com um print do elemento, e você escolhe a skill do seu design system.',
    en: 'The agent now checks its own work with a picture of the element, and you pick your design system skill.',
  },
};

export const CHANGELOG_URL = { pt: 'https://ilse.design/changelog?lang=pt', en: 'https://ilse.design/en/changelog' } as const;

/** Where the toolbar remembers the last version it ran with (per browser, per app) */
export const SEEN_VERSION_KEY = 'ilse-seen-version';

/** a > b, by x.y.z (a prerelease counts as its release): two apps on one port with different versions don't re-announce */
function newer(a: string, b: string): boolean {
  const pa = a.split(/[.-]/).map(Number), pb = b.split(/[.-]/).map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  return false;
}

/** Remember a version as seen: at first run (nothing to compare later otherwise) and when the notice is closed */
export function markSeen(version: string) {
  try { localStorage.setItem(SEEN_VERSION_KEY, version); } catch { /* no storage */ }
}

/**
 * The version to announce, or null. Only after an update: a first run (nothing seen yet)
 * and the same version say nothing, and so does a version with no summary.
 */
export function whatsNewFor(current: string | undefined, lastSeen: string | null): string | null {
  if (!current || !lastSeen || !newer(current, lastSeen)) return null;
  // The newest summary since the last seen version: skipping 0.15 → 0.16.1 still says 0.16's
  return Object.keys(WHATS_NEW)
    .filter((v) => newer(v, lastSeen) && !newer(v, current))
    .sort((a, b) => (newer(a, b) ? -1 : 1))[0] ?? null;
}
