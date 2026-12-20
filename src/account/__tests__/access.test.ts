import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, rmSync } from 'node:fs';

// Set before the imports: user-config.ts resolves its folder once, on load
const home = vi.hoisted(() => ({ dir: `${process.env.TMPDIR ?? '/tmp'}/ilse-access-${process.pid}` }));
vi.mock('node:os', async (original) => ({ ...(await original<typeof import('node:os')>()), homedir: () => home.dir }));

const { temporaryAccess } = await import('../access.js');
const { dailyCheck, proUpdate } = await import('../session.js');
const { accountDir, loadAccount, readLicense, saveAccount } = await import('../store.js');

const END = '2027-01-02T12:00:00.000Z';
const before = Date.parse('2027-01-01T00:00:00Z');
const after = Date.parse('2027-01-03T00:00:00Z');
const license = (plan: string, expiresAt = END) => `ILSE1.${Buffer.from(JSON.stringify({ v: 2, plan, expiresAt })).toString('base64url')}.sig`;
const sign = (plan: string) => saveAccount({ email: 'a@b.co', token: 't', connectedAt: '' }, license(plan));
const answer = (status: number, body: unknown) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })));
const versions = { ilseVersion: '0.14.0', proVersion: null };

beforeEach(() => { mkdirSync(home.dir, { recursive: true }); });
afterEach(() => { rmSync(home.dir, { recursive: true, force: true }); vi.unstubAllGlobals(); });

describe('access with an end date', () => {
  it('the trial ends on its date; a founder never does', () => {
    sign('trial');
    expect(temporaryAccess(accountDir(), before)).toEqual({ until: END, ended: false });
    expect(temporaryAccess(accountDir(), after)?.ended).toBe(true);
    sign('founder');
    expect(temporaryAccess(accountDir(), after)).toBeNull();
  });

  it('when it ends, the machine stays signed in', async () => {
    sign('trial');
    answer(401, { error: 'ended' });
    expect(await dailyCheck(versions, after)).toBe('ended');
    expect(loadAccount()?.email).toBe('a@b.co');
  });

  it('says it ended offline too', async () => {
    sign('trial');
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    expect(await dailyCheck(versions, after)).toBe('ended');
  });

  it('asks again at every start, so a purchase brings Pro back the same day', async () => {
    sign('trial');
    answer(401, { error: 'ended' });
    await dailyCheck(versions, after);
    answer(200, { license: license('founder', '2027-02-02T00:00:00Z') });
    expect(await dailyCheck(versions, after + 60_000)).toBe('renewed');
    expect(readLicense()).toBe(license('founder', '2027-02-02T00:00:00Z'));
    expect(temporaryAccess(accountDir(), after)).toBeNull();
  });

  it('says there is a newer Pro, until it is installed or the updates ended', async () => {
    const founder = (updatesUntil: string) => `ILSE1.${Buffer.from(JSON.stringify({ v: 2, plan: 'founder', updatesUntil, expiresAt: END })).toString('base64url')}.sig`;
    sign('founder');
    answer(200, { license: founder('2027-10-22'), latest: { ilse: '0.14.0', pro: '0.2.0' } });
    await dailyCheck(versions, before);
    const now = new Date(before);
    expect(proUpdate('0.1.0', now)).toBe('0.2.0');
    expect(proUpdate('0.2.0', now)).toBeNull();
    expect(proUpdate(undefined, now)).toBeNull();
    expect(proUpdate('0.1.0', new Date('2027-11-01'))).toBeNull();
  });

  it('a revoked machine is still signed out', async () => {
    sign('trial');
    answer(401, { error: 'revoked' });
    expect(await dailyCheck(versions, after)).toBe('revoked');
    expect(loadAccount()).toBeNull();
  });
});
