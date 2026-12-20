/**
 * MCP over HTTP, served by the running `ilse` itself (localhost only).
 *
 * One process holds the toolbar connection, the annotations, the undo stack and
 * the MCP endpoint — so an agent connected here sees exactly what the designer
 * sent. Stateless transport: a fresh server per request, the state lives in the
 * store. Every request needs `Authorization: Bearer <token from ~/.ilse/token>`.
 */

import type { IncomingMessage, ServerResponse } from 'node:http';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createIlseMcpServer, createScreenMcpServer, type ToolHooks } from './tools.js';
import { checkBearer } from '../config/local-token.js';
import { isRunToken } from '../bridge/screen.js';

export const MCP_PATH = '/mcp';
/** The agent Ilse runs: the screenshot tool alone, with a token made for that run */
export const MCP_SCREEN_PATH = '/mcp/screen';

export function createMcpHttpHandler(opts: { version: string; token: string; hooks?: ToolHooks }) {
  return async (req: IncomingMessage, res: ServerResponse): Promise<boolean> => {
    const path = req.url ? new URL(req.url, 'http://localhost').pathname : '';
    if (path === MCP_SCREEN_PATH) {
      const screenshot = opts.hooks?.screenshot;
      if (!screenshot || !isRunToken(req.headers.authorization)) {
        res.writeHead(401, { 'content-type': 'application/json', 'www-authenticate': 'Bearer' });
        res.end(JSON.stringify({ error: 'Not an Ilse run' }));
        return true;
      }
      await serve(createScreenMcpServer(opts.version, screenshot), req, res);
      return true;
    }
    if (path !== MCP_PATH) return false;

    if (!checkBearer(req.headers.authorization, opts.token)) {
      res.writeHead(401, { 'content-type': 'application/json', 'www-authenticate': 'Bearer' });
      res.end(JSON.stringify({ error: 'Missing or invalid Ilse token (see ~/.ilse/token)' }));
      return true;
    }

    await serve(createIlseMcpServer(opts.version, opts.hooks), req, res);
    return true;
  };
}

async function serve(server: ReturnType<typeof createIlseMcpServer>, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on('close', () => { void transport.close(); void server.close(); });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res);
  } catch (err) {
    if (!res.headersSent) {
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: (err as Error).message }));
    }
  }
}
