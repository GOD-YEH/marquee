// The real server that start.mjs has started, for the checks beside this file.
import fs from 'node:fs';
import net from 'node:net';
import type { TestContext } from 'node:test';
import { Jellyfin, login, setDeviceId, setDeviceName, type Item } from '../../src/api/jellyfin';

// The client asks the page's window for its timers.
(globalThis as any).window ??= globalThis;

type Person = 'api' | 'player' | 'downloads' | 'web' | 'android' | 'guest';
type SignIn = { name: string; password: string };
export const real: { url: string; version: string; admin: SignIn; people: Record<Person, SignIn> } = JSON.parse(fs.readFileSync(process.env.MARQUEE_SERVER || 'check-server/server.json', 'utf8'));

/** Whether the server is at least this version. */
export const since = (version: string) => real.version.localeCompare(version, 'en', { numeric: true }) >= 0;

/** Signs in as if on a device of one's own. */
export async function signIn(who: Person | 'admin', device: string = who) {
  setDeviceName(`Checks, ${device}`);
  setDeviceId(`checks-${device}`);
  const { name, password } = who === 'admin' ? real.admin : real.people[who];
  return new Jellyfin(await login(real.url, name, password));
}

/** A film, a show or an episode by its name. */
export async function named(jf: Jellyfin, name: string): Promise<Item> {
  const found = (await jf.items({ recursive: true, includeItemTypes: 'Movie,Series,Episode', limit: 100 })).Items.find((x) => x.Name === name);
  if (!found) throw new Error(`The server has no ${name}.`);
  return found;
}

export const names = (list: { Name?: string }[]) => list.map((x) => x.Name);

/** Another address of the server, on which it answers slowly (some 3 MB a second) until `hurry()`. */
export async function slowly(t: TestContext) {
  let slow = true;
  const line = net.createServer((a) => {
    const b = net.connect(Number(new URL(real.url).port), '127.0.0.1');
    for (const [one, other] of [[a, b], [b, a]]) one.on('error', () => other.destroy()).on('close', () => other.destroy());
    a.pipe(b);
    b.on('data', (d) => {
      const room = a.write(d);
      if (!slow && room) return;
      b.pause();
      if (room) setTimeout(() => b.resume(), 20);
      else a.once('drain', () => b.resume());
    });
  });
  await new Promise<void>((ready) => line.listen(0, '127.0.0.1', ready));
  t.after(() => void line.close());
  return { url: `http://127.0.0.1:${(line.address() as net.AddressInfo).port}`, hurry: () => void (slow = false) };
}
