import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const port = Number(process.env.PORT ?? 4173);
const root = new URL('../public/', import.meta.url);
const types = {
  html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css',
  json: 'application/json', svg: 'image/svg+xml', png: 'image/png', webp: 'image/webp', woff2: 'font/woff2',
};

createServer(async (request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  const relative = path === '/' ? 'index.html' : path.slice(1);
  if (!/^[\w./-]+$/.test(relative) || relative.split('/').some(part => part.startsWith('.'))
    || !['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(404).end();
    return;
  }
  try {
    const bytes = await readFile(new URL(relative, root));
    response.writeHead(200, {
      'Content-Type': types[relative.split('.').at(-1)] ?? 'application/octet-stream',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    }).end(request.method === 'HEAD' ? undefined : bytes);
  } catch {
    response.writeHead(404).end();
  }
}).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}`));
