import { describe, it, expect } from 'vitest';
import { WHATS_NEW, whatsNewFor } from '../whats-new.js';

const withSummary = Object.keys(WHATS_NEW)[0];

describe('what\'s new after an update', () => {
  it('says it once the version changed and it has a summary', () => {
    expect(whatsNewFor(withSummary, '0.0.1')).toBe(withSummary);
  });
  it('first run (nothing seen yet): nothing', () => {
    expect(whatsNewFor(withSummary, null)).toBeNull();
  });
  it('same version: nothing', () => {
    expect(whatsNewFor(withSummary, withSummary)).toBeNull();
  });
  it('an older version than the one seen (two apps on one port): nothing', () => {
    expect(whatsNewFor(withSummary, '99.0.0')).toBeNull();
  });
  it('a version with no summary: nothing new since the last seen', () => {
    expect(whatsNewFor('99.0.0', withSummary)).toBeNull();
  });
  it('a later version with no summary of its own: the newest summary since the last seen', () => {
    expect(whatsNewFor('99.0.0', '0.0.1')).toBe(withSummary);
  });
  it('CLI that does not say its version: nothing', () => {
    expect(whatsNewFor(undefined, '0.0.1')).toBeNull();
  });
});
