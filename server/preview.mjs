import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { createAiProxy } from './ai-proxy.ts';
import { loadEnvironment, sdkRoot } from './environment.mjs';

loadEnvironment();
const root = await realpath(process.argv[2]);
const port = Number(process.env.PORT || 4173);
const handler = createAiProxy(sdkRoot());
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.png': 'image/png', '.ico': 'image/x-icon' };
const server = createServer((request, response) => {
  void handler(request, response, () => {
    void serve(request, response).catch(() => { if (!response.headersSent) response.writeHead(404); response.end(); });
  });
});
async function serve(request, response) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return response.writeHead(405).end();
  const url = new URL(request.url, 'http://localhost');
  const pathname = decodeURIComponent(url.pathname);
  const file = await realpath(resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname)));
  if (!file.startsWith(root + sep) || !(await stat(file)).isFile()) return response.writeHead(404).end();
  response.setHeader('Content-Type', types[extname(file)] || 'application/octet-stream');
  if (request.method === 'HEAD') return response.end();
  createReadStream(file).on('error', () => response.destroy()).pipe(response);
}
server.listen(port, '127.0.0.1', () => console.log(`Sample Browser is available at http://127.0.0.1:${port}/`));
