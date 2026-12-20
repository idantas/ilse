/**
 * Pro for a while: plans with an end date (the trial coupon, the crew). The license says which
 * plan it is and when it ends, so this machine knows on its own, online or not. The site decides
 * the dates (ilse-site, lib/offer.ts, PLAN_DAYS); Pro checks the signature.
 */

import { accountDir, readLicense } from './store.js';

const TEMPORARY = ['trial', 'crew'];

export interface TemporaryAccess {
  /** ISO date the access ends */
  until: string;
  ended: boolean;
}

/** null: no license here, or one without an end (a founder's) */
export function temporaryAccess(dir = accountDir(), now = Date.now()): TemporaryAccess | null {
  const payload = readLicense(dir)?.split('.')[1];
  if (!payload) return null;
  try {
    const { plan, expiresAt } = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { plan?: unknown; expiresAt?: unknown };
    if (typeof plan !== 'string' || !TEMPORARY.includes(plan) || typeof expiresAt !== 'string') return null;
    const end = Date.parse(expiresAt);
    return Number.isFinite(end) ? { until: expiresAt, ended: end <= now } : null;
  } catch {
    return null;
  }
}

/** Where to buy Pro, and where to talk to who makes Ilse */
export const proLinks = (locale: 'pt' | 'en') => locale === 'pt'
  ? { buy: 'https://ilse.design/onboarding', talk: 'https://www.iversondantas.com/pt-br/agendar?agenda=ilse' }
  : { buy: 'https://ilse.design/en/onboarding', talk: 'https://www.iversondantas.com/en/agendar?agenda=ilse' };
