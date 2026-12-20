/**
 * Sign-in from the toolbar (Settings → Sign in to Ilse Pro). Same `login()` as
 * the terminal; the toolbar only sees the state below — the code to confirm,
 * the email once connected — never the token or the license.
 */

import { proLinks, temporaryAccess } from './access.js';
import { loadAccount, readLicense } from './store.js';
import { login, logout, type LoginOutcome } from './session.js';
import type { LoginStart } from './client.js';

export interface AccountState {
  email: string | null;
  /** Waiting for the person to confirm this code on the site */
  pending: { userCode: string; uri: string } | null;
  /** How the last attempt ended, for one line in the toolbar */
  last: LoginOutcome['status'] | null;
  /** Signed in during this run with Pro installed but off: it loads on the next start */
  restartNeeded: boolean;
  /** The account has Pro and it isn't on this machine: downloading it now */
  installing: boolean;
  /** That download didn't work: `ilse upgrade` tries again */
  installFailed: boolean;
  /** The access had an end date (trial, crew) and it passed: Pro is off, and where to go from here */
  ended: { until: string; buy: string; talk: string } | null;
}

export function createAccountControl({
  locale,
  broadcast,
  openBrowser,
  proActive,
  proInstalled,
  installPro,
}: {
  locale: () => 'pt' | 'en';
  broadcast: (state: AccountState) => void;
  openBrowser: (url: string) => void;
  /** Pro loaded with a valid license in this run */
  proActive: boolean;
  /** Pro's files are on this machine (licensed or not) */
  proInstalled: boolean;
  /**
   * Installs Pro (and tells the site), true when it's on the machine after. Signing in
   * is how a founder gets Pro, the same as `ilse login`; only ~/.ilse changes.
   */
  installPro?: () => Promise<boolean>;
}) {
  let installed = proInstalled;
  let installing = false;
  let installFailed = false;
  let pending: AccountState['pending'] = null;
  let last: AccountState['last'] = null;
  let abort: AbortController | null = null;

  const state = (): AccountState => {
    const email = loadAccount()?.email ?? null;
    const access = email ? temporaryAccess() : null;
    const ended = access?.ended ? { until: access.until, ...proLinks(locale()) } : null;
    return { email, pending, last, restartNeeded: !!email && installed && !proActive && !installing && !ended, installing, installFailed, ended };
  };
  const push = () => broadcast(state());

  return {
    state,
    login() {
      if (abort) return; // one sign-in at a time
      abort = new AbortController();
      last = null;
      void login({
        locale: locale(),
        signal: abort.signal,
        onCode: (start: LoginStart) => {
          pending = { userCode: start.userCode, uri: start.verificationUri };
          openBrowser(start.verificationUri);
          push();
        },
      }).then(async (r) => {
        abort = null;
        pending = null;
        last = r.status;
        installFailed = false;
        // Paid and Pro isn't here yet: install it now (a free account has no license)
        const install = r.status === 'ok' && !installed && installPro && readLicense();
        if (install) installing = true;
        push();
        if (!install) return;
        installed = await installPro().catch(() => false);
        installing = false;
        installFailed = !installed;
        push();
      });
      push();
    },
    cancel() {
      abort?.abort();
    },
    async logout() {
      abort?.abort();
      await logout();
      last = null;
      push();
    },
  };
}

export type AccountControl = ReturnType<typeof createAccountControl>;
