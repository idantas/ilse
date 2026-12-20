import { describe, it, expect } from 'vitest';
import { buildBatchPrompt, screenMcpConfig, lookRules } from '../executor.js';
import type { Annotation } from '../../types.js';

const ann = { id: 'a1', note: 'mais respiro no botão', element: 'button.cta', styles: {}, intent: 'fix', status: 'pending', timestamp: 0 } as unknown as Annotation;

describe('the agent is told to look at its own work', () => {
  it('only when it can', () => {
    expect(buildBatchPrompt([ann], { screen: true })).toContain('ilse_screenshot');
    expect(buildBatchPrompt([ann])).not.toContain('ilse_screenshot');
    expect(buildBatchPrompt([ann], { isResume: true, screen: true })).toContain('ilse_screenshot');
  });

  it('caps the looks and says what to do when it cannot see', () => {
    const rules = lookRules().join('\n');
    expect(rules).toContain('At most 2 looks');
    expect(rules).toContain('(not checked on screen)');
  });

  it('MCP config: nothing, or the screenshot server alone with the run token', () => {
    expect(JSON.parse(screenMcpConfig())).toEqual({ mcpServers: {} });
    const cfg = JSON.parse(screenMcpConfig({ url: 'http://127.0.0.1:4747/mcp/screen', token: 'ilse_run_x' }));
    expect(Object.keys(cfg.mcpServers)).toEqual(['ilse']);
    expect(cfg.mcpServers.ilse).toMatchObject({ type: 'http', url: 'http://127.0.0.1:4747/mcp/screen', headers: { Authorization: 'Bearer ilse_run_x' } });
  });
});
