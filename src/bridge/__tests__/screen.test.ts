import { describe, it, expect } from 'vitest';
import { requestScreenshot, receiveScreenshot, parseShot, pendingScreenshots, mintRunToken, revokeRunToken, isRunToken, screenshotsEnabled } from '../screen.js';

const PNG = 'data:image/png;base64,' + Buffer.from('fake-png').toString('base64');

describe('screenshots for the agent', () => {
  it('asks the toolbar and resolves with its picture', async () => {
    const sent: Record<string, unknown>[] = [];
    const pending = requestScreenshot({ annotationId: 'a1' }, { send: (m) => { sent.push(m); return 1; } });
    expect(sent[0]).toMatchObject({ type: 'screenshot_request', annotationId: 'a1' });
    expect(receiveScreenshot({ type: 'screenshot', id: sent[0].id, dataUrl: PNG, width: 800, height: 600, note: 'The element' })).toBe(true);
    const r = await pending;
    expect(r.ok && r.shot.png.toString()).toBe('fake-png');
    expect(r.ok && r.shot.width).toBe(800);
    expect(pendingScreenshots()).toBe(0);
  });

  it('first tab wins; a late answer is dropped', async () => {
    let id = '';
    const pending = requestScreenshot({ viewport: true }, { send: (m) => { id = m.id as string; return 2; } });
    receiveScreenshot({ id, dataUrl: PNG });
    expect(receiveScreenshot({ id, dataUrl: PNG })).toBe(false);
    expect((await pending).ok).toBe(true);
  });

  it('a tab on another page, or one that failed, does not win over the tab with the element', async () => {
    let id = '';
    const ask = () => requestScreenshot({ annotationId: 'a1' }, { send: (m) => { id = m.id as string; return 3; } });
    const pending = ask();
    receiveScreenshot({ id, dataUrl: PNG, note: 'other page', miss: true });
    receiveScreenshot({ id, error: 'too long' });
    receiveScreenshot({ id, dataUrl: PNG, note: 'The element' });
    expect(await pending).toMatchObject({ ok: true, shot: { note: 'The element' } });

    // Nobody has it: the other page's picture, which says so, beats an error
    const none = ask();
    receiveScreenshot({ id, dataUrl: PNG, note: 'other page', miss: true });
    receiveScreenshot({ id, error: 'too long' });
    receiveScreenshot({ id, error: 'too long' });
    expect(await none).toMatchObject({ ok: true, shot: { note: 'other page' } });
    expect(pendingScreenshots()).toBe(0);
  });

  it('says so when no toolbar is open', async () => {
    const r = await requestScreenshot({}, { send: () => 0 });
    expect(r).toMatchObject({ ok: false });
    expect(pendingScreenshots()).toBe(0);
  });

  it('gives up when the page does not answer', async () => {
    const r = await requestScreenshot({}, { send: () => 1 }, 20);
    expect(r.ok).toBe(false);
    expect(pendingScreenshots()).toBe(0);
  });

  it('passes the toolbar error through and rejects what is not a PNG', () => {
    expect(parseShot({ error: 'too long' })).toEqual({ ok: false, error: 'too long' });
    expect(parseShot({ dataUrl: 'data:image/svg+xml;base64,AAAA' }).ok).toBe(false);
    expect(parseShot({ dataUrl: 'javascript:alert(1)' }).ok).toBe(false);
    expect(parseShot({ dataUrl: 'data:image/png;base64,' }).ok).toBe(false);
  });

  it('run tokens open the screen endpoint only while the run lasts', () => {
    const token = mintRunToken();
    expect(isRunToken(`Bearer ${token}`)).toBe(true);
    expect(isRunToken('Bearer nope')).toBe(false);
    expect(isRunToken(undefined)).toBe(false);
    revokeRunToken(token);
    expect(isRunToken(`Bearer ${token}`)).toBe(false);
  });

  it('has an off switch', () => {
    expect(screenshotsEnabled({})).toBe(true);
    expect(screenshotsEnabled({ ILSE_SCREENSHOT: '0' })).toBe(false);
  });
});
