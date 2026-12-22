// A small web server for the tests, on a free port of this computer.
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { TestContext } from 'node:test';

export interface Asked {
  method: string;
  path: string;
  headers: http.IncomingHttpHeaders;
  body: string;
}
export type Answer = (asked: Asked, res: http.ServerResponse) => void;

/** Starts a server that ends with the test. `asked` holds every request it got; `answer` can be changed. */
export async function serve(t: TestContext, answer: Answer) {
  const it = { url: '', asked: [] as Asked[], answer, close: () => {} };
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      const asked = { method: req.method ?? '', path: req.url ?? '', headers: req.headers, body };
      it.asked.push(asked);
      it.answer(asked, res);
    });
  });
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
  it.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  it.close = () => {
    server.closeAllConnections();
    server.close();
  };
  t.after(it.close);
  return it;
}

export const json = (res: http.ServerResponse, value: unknown, status = 200) =>
  res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(value));

/** Resolves once `ready` is true, looking often; fails after `ms`. */
export async function until(ready: () => unknown, ms = 5_000) {
  const end = Date.now() + ms;
  while (!(await ready())) {
    if (Date.now() > end) throw new Error(`Still waiting after ${ms} ms for: ${ready}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}
