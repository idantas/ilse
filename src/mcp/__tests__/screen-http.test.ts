import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { startServer, stopServer, getPort } from '../../bridge/ws-server.js';
import { mintRunToken, revokeRunToken } from '../../bridge/screen.js';
import { createMcpHttpHandler, MCP_SCREEN_PATH } from '../http.js';

const TOKEN = 'ilse_test_token';
const asked: unknown[] = [];

async function client(path: string, token: string) {
  const c = new Client({ name: 'test', version: '0' });
  await c.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${getPort()}${path}`), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }));
  return c;
}

describe('the agent looks at its own work over MCP', () => {
  beforeAll(async () => {
    await startServer({
      port: 4762,
      httpHandler: createMcpHttpHandler({
        version: 'test',
        token: TOKEN,
        hooks: {
          screenshot: async (req) => {
            asked.push(req);
            return req.selector === '.gone'
              ? { ok: false, error: 'No browser tab has the Ilse toolbar open' }
              : { ok: true, shot: { png: Buffer.from('png'), width: 10, height: 20, note: 'The element' } };
          },
        },
      }),
    });
  });
  afterAll(() => stopServer());

  it('the screen endpoint takes a run token, never the user token', async () => {
    const res = await fetch(`http://127.0.0.1:${getPort()}${MCP_SCREEN_PATH}`, { method: 'POST', body: '{}', headers: { Authorization: `Bearer ${TOKEN}` } });
    expect(res.status).toBe(401);
  });

  it('serves only ilse_screenshot to the run, and returns an image', async () => {
    const token = mintRunToken();
    const c = await client(MCP_SCREEN_PATH, token);
    const { tools } = await c.listTools();
    expect(tools.map(t => t.name)).toEqual(['ilse_screenshot']);
    const r = await c.callTool({ name: 'ilse_screenshot', arguments: { annotationId: 'a7' } }) as { content: Array<{ type: string; data?: string; text?: string }> };
    expect(r.content[0]).toMatchObject({ type: 'image', mimeType: 'image/png', data: Buffer.from('png').toString('base64') });
    expect(r.content[1].text).toContain('10×20');
    expect(asked.at(-1)).toMatchObject({ annotationId: 'a7' });
    const failed = await c.callTool({ name: 'ilse_screenshot', arguments: { selector: '.gone' } }) as { content: Array<{ text?: string }> };
    expect(failed.content[0].text).toContain('not checked on screen');
    await c.close();
    revokeRunToken(token);
    await expect(client(MCP_SCREEN_PATH, token)).rejects.toThrow();
  });

  it('agents pulling work over /mcp get the tool too', async () => {
    const c = await client('/mcp', TOKEN);
    const { tools } = await c.listTools();
    expect(tools.map(t => t.name)).toContain('ilse_screenshot');
    expect(c.getInstructions()).toContain('ilse_screenshot');
    await c.close();
  });
});
