import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';

const root = resolve('dist');
const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
await readFile(resolve(root, 'index.html'));
const server = createServer(async (request, response) => {
  if (!['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  try {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    const path = resolve(root, `.${pathname === '/' ? '/index.html' : pathname}`);
    const type = mime[extname(path)];
    if (!path.startsWith(root + sep) || !type) {
      response.writeHead(404).end();
      return;
    }
    const body = await readFile(path);
    const baseHeaders = { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Accept-Ranges': 'bytes' };
    const range = request.headers.range;
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      const start = match && match[1] !== '' ? Number(match[1]) : NaN;
      const end = match && match[2] !== '' ? Number(match[2]) : body.length - 1;
      if (Number.isInteger(start) && start >= 0 && start < body.length && Number.isInteger(end) && end >= start && end < body.length) {
        const chunk = body.subarray(start, end + 1);
        response.writeHead(206, {
          ...baseHeaders,
          'Content-Length': chunk.length,
          'Content-Range': `bytes ${start}-${end}/${body.length}`,
        });
        response.end(request.method === 'GET' ? chunk : undefined);
        return;
      }
      response.writeHead(416, { 'Content-Range': `bytes */${body.length}` }).end();
      return;
    }
    response.writeHead(200, { ...baseHeaders, 'Content-Length': body.length });
    response.end(request.method === 'GET' ? body : undefined);
  } catch {
    response.writeHead(404).end();
  }
});
server.listen(Number(process.env.PORT ?? 8080), process.env.HOST ?? '127.0.0.1', () => {
  console.log(`本地地址 http://${server.address().address}:${server.address().port}`);
});
