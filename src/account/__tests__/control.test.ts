import { describe, expect, it, vi } from 'vitest';

// The control only orchestrates: login/logout and the files are mocked here
const session = vi.hoisted(() => ({
  login: vi.fn(),
  logout: vi.fn(async () => true),
}));
const store = vi.hoisted(() => ({ email: null as string | null, license: null as string | null }));
const access = vi.hoisted(() => ({ value: null as { until: string; ended: boolean } | null }));
vi.mock('../session.js', () => session);
vi.mock('../access.js', async (original) => ({ ...(await original<typeof import('../access.js')>()), temporaryAccess: () => access.value }));
vi.mock('../store.js', () => ({
  loadAccount: () => (store.email ? { email: store.email, token: 't', connectedAt: '' } : null),
  readLicense: () => store.license,
}));

const { createAccountControl } = await import('../control.js');

function make(over: Partial<Parameters<typeof createAccountControl>[0]> = {}) {
  const states: unknown[] = [];
  const opened: string[] = [];
  const control = createAccountControl({
    locale: () => 'pt',
    broadcast: (s) => states.push(s),
    openBrowser: (u) => opened.push(u),
    proActive: false,
    proInstalled: true,
    ...over,
  });
  return { control, states, opened };
}

describe('account control (toolbar sign-in)', () => {
  it('shows the code, opens the page, then the email — never the token', async () => {
    store.email = null;
    let finish!: (v: unknown) => void;
    session.login.mockImplementation(({ onCode }) => {
      onCode({ deviceCode: 'secret-device-code', userCode: 'ABCD-EFGH', verificationUri: 'https://site/conta/conectar?code=ABCD-EFGH', interval: 5, expiresIn: 600 });
      return new Promise((r) => { finish = r; });
    });
    const { control, states, opened } = make();
    control.login();
    expect(opened).toEqual(['https://site/conta/conectar?code=ABCD-EFGH']);
    expect(control.state().pending).toEqual({ userCode: 'ABCD-EFGH', uri: 'https://site/conta/conectar?code=ABCD-EFGH' });
    expect(JSON.stringify(states)).not.toContain('secret-device-code');

    store.email = 'a@b.co';
    finish({ status: 'ok', email: 'a@b.co' });
    await new Promise((r) => setTimeout(r, 0));
    expect(control.state()).toEqual({ email: 'a@b.co', pending: null, last: 'ok', restartNeeded: true, installing: false, installFailed: false, ended: null });
  });

  it('access that ended offers Pro and a talk, not a restart', () => {
    store.email = 'a@b.co';
    access.value = { until: '2027-01-02T00:00:00Z', ended: true };
    const { ended, restartNeeded } = make().control.state();
    access.value = null;
    expect(restartNeeded).toBe(false);
    expect(ended).toMatchObject({ until: '2027-01-02T00:00:00Z', buy: 'https://ilse.design/onboarding' });
  });

  it('asks for a restart only when Pro is installed and not running yet', () => {
    store.email = 'a@b.co';
    expect(make({ proActive: true }).control.state().restartNeeded).toBe(false);
    expect(make({ proInstalled: false }).control.state().restartNeeded).toBe(false);
    expect(make().control.state().restartNeeded).toBe(true);
  });

  it('runs one sign-in at a time', () => {
    store.email = null;
    session.login.mockReset();
    session.login.mockImplementation(() => new Promise(() => {}));
    const { control } = make();
    control.login();
    control.login();
    expect(session.login).toHaveBeenCalledTimes(1);
  });

  it('installs Pro after sign-in when the account has it and the machine does not', async () => {
    store.email = null;
    store.license = 'signed-license';
    session.login.mockReset();
    session.login.mockImplementation(async () => { store.email = 'a@b.co'; return { status: 'ok', email: 'a@b.co' }; });
    let done!: (v: boolean) => void;
    const installPro = vi.fn(() => new Promise<boolean>((r) => { done = r; }));
    const { control } = make({ proInstalled: false, installPro });
    control.login();
    await new Promise((r) => setTimeout(r, 0));
    expect(installPro).toHaveBeenCalledTimes(1);
    expect(control.state()).toMatchObject({ installing: true, restartNeeded: false });
    done(true);
    await new Promise((r) => setTimeout(r, 0));
    expect(control.state()).toMatchObject({ installing: false, installFailed: false, restartNeeded: true });
  });

  it('says so when the install fails, and installs nothing for a free account', async () => {
    store.email = null;
    store.license = 'signed-license';
    session.login.mockReset();
    session.login.mockImplementation(async () => { store.email = 'a@b.co'; return { status: 'ok', email: 'a@b.co' }; });
    const failing = make({ proInstalled: false, installPro: async () => false });
    failing.control.login();
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    expect(failing.control.state()).toMatchObject({ installing: false, installFailed: true, restartNeeded: false });

    store.email = null;
    store.license = null;
    const installPro = vi.fn(async () => true);
    const free = make({ proInstalled: false, installPro });
    free.control.login();
    await new Promise((r) => setTimeout(r, 0));
    expect(installPro).not.toHaveBeenCalled();
  });
});
