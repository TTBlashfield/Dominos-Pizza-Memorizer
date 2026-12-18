// Guards for what gets published: complete offline cache, matching versions, install metadata,
// no external network calls, and never a builds file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { execFileSync } from 'node:child_process';
import vm from 'node:vm';
import { ROOT, DOCS } from './helpers.mjs';

const read = (rel) => readFileSync(join(DOCS, rel), 'utf8');

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [relative(DOCS, full).split('\\').join('/')];
  });
}

function shellFiles(swPath = 'sw.js') {
  const sw = read(swPath);
  const block = /const SHELL_FILES = \[([\s\S]*?)\];/.exec(sw)[1];
  return [...block.matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

const NOT_CACHED = new Set(['sw.js', 'robots.txt', '.nojekyll']);

test('every app file is in the offline cache list, and every listed file exists', () => {
  const listed = new Set(shellFiles());
  for (const f of walk(DOCS)) {
    if (NOT_CACHED.has(f) || f.startsWith('pay/')) continue;
    assert.ok(listed.has(f), `${f} is missing from SHELL_FILES in sw.js (it would break offline)`);
  }
  for (const f of listed) {
    if (f === './') continue;
    assert.ok(existsSync(join(DOCS, f)), `sw.js lists ${f} but it doesn't exist`);
  }
});

// Pay Tracker used to live in pay/. It moved out; pay/ now only says so and cleans up old installs.

test('pay/ only holds the "Pay Tracker has moved" page and its clean-up', () => {
  const files = walk(join(DOCS, 'pay')).map((f) => f.slice('pay/'.length)).sort();
  assert.deepEqual(files, ['index.html', 'moved.css', 'moved.js', 'sw.js']);
  const html = read('pay/index.html');
  assert.match(html, /<meta name="robots" content="noindex/);
  assert.match(html, /Content-Security-Policy" content="default-src 'self'/);
  assert.doesNotMatch(html, /rel="manifest"/, 'it must not be installable as an app again');
  assert.match(html, /<a href="\.\.\/">Open Makeline<\/a>/);
  for (const [, ref] of html.matchAll(/(?:src|href)="([^"#]+)"/g)) {
    if (ref === '../') continue;
    assert.ok(existsSync(join(DOCS, 'pay', ref)), `pay/index.html links to ${ref}, which doesn't exist`);
  }
  for (const id of ['old-data', 'save', 'delete', 'status']) assert.match(html, new RegExp(`id="${id}"`));
});

test('Makeline\'s service worker leaves pay/ alone, so the network serves the moved page', () => {
  assert.match(read('sw.js'), /startsWith\(scope\.pathname \+ 'pay\/'\)\) return;/);
});

test('pay/sw.js removes the old Pay Tracker (its caches and itself), reloads its pages, and leaves Makeline alone', async () => {
  const on = {};
  const deleted = [];
  const navigated = [];
  let skipped = false;
  let unregistered = false;
  const sw = {
    Promise,
    addEventListener: (type, fn) => { on[type] = fn; },
    skipWaiting: async () => { skipped = true; },
    caches: {
      keys: async () => ['makeline-shell-1.7.1', 'makeline-data-v1', 'paytracker-shell-1.0.0', 'paytracker-shell-0.9.0'],
      delete: async (k) => { deleted.push(k); return true; },
    },
    registration: { unregister: async () => { unregistered = true; return true; } },
    clients: {
      matchAll: async (opts) => {
        assert.equal(opts && opts.type, 'window', 'only browser windows are reloaded');
        return [
          { url: 'https://x.github.io/makeline/pay/', navigate: async (u) => { navigated.push(u); } },
          { url: 'https://x.github.io/makeline/pay/#hours', navigate: async () => { throw new TypeError('not controlled'); } },
        ];
      },
    },
  };
  sw.self = sw;
  vm.createContext(sw);
  vm.runInContext(read('pay/sw.js'), sw, { filename: 'pay/sw.js' });
  assert.deepEqual(Object.keys(on).sort(), ['activate', 'install'], 'no fetch handler, so nothing is served from the old copy');

  on.install({ waitUntil() {} });
  assert.ok(skipped, 'takes over straight away');
  let work;
  on.activate({ waitUntil: (p) => { work = p; } });
  await work;
  assert.deepEqual(deleted.sort(), ['paytracker-shell-0.9.0', 'paytracker-shell-1.0.0']);
  assert.ok(unregistered);
  assert.deepEqual(navigated, ['https://x.github.io/makeline/pay/']);
});

async function runMovedPage({ saved = null } = {}) {
  const unregistered = [];
  const deleted = [];
  const el = () => ({ hidden: true, textContent: '', listeners: {}, addEventListener(t, fn) { this.listeners[t] = fn; } });
  const els = { 'old-data': el(), status: el(), save: el(), delete: el() };
  const reg = (scope) => ({ scope, unregister: async () => { unregistered.push(scope); return true; } });
  const page = {
    URL, Promise, setTimeout, JSON, String, Array,
    location: { href: 'https://x.github.io/makeline/pay/' },
    navigator: {
      serviceWorker: { getRegistrations: async () => [reg('https://x.github.io/makeline/'), reg('https://x.github.io/makeline/pay/')] },
    },
    caches: {
      keys: async () => ['makeline-shell-1.7.1', 'makeline-data-v1', 'paytracker-shell-1.0.0'],
      delete: async (k) => { deleted.push(k); return true; },
    },
    localStorage: { getItem: (k) => (k === 'paytracker-v1' ? saved : null) },
    document: { getElementById: (id) => els[id] },
  };
  page.self = page;
  vm.createContext(page);
  vm.runInContext(read('pay/moved.js'), page, { filename: 'pay/moved.js' });
  await new Promise((r) => setTimeout(r, 0));
  return { unregistered, deleted, els };
}

test('the moved page removes only the old Pay Tracker worker and caches, never Makeline\'s', async () => {
  const { unregistered, deleted, els } = await runMovedPage();
  assert.deepEqual(unregistered, ['https://x.github.io/makeline/pay/']);
  assert.deepEqual(deleted, ['paytracker-shell-1.0.0']);
  assert.equal(els['old-data'].hidden, true, 'nothing saved, so nothing to offer');
});

test('the moved page offers to save or delete old hours and payslips, but not an empty start', async () => {
  const person = (extra) => ({ id: 'a', name: 'Me', rates: [], frequency: 'weekly', anchor: '', shifts: [], payslips: [], ...extra });
  const empty = JSON.stringify({ version: 1, people: [person()], currentId: 'a' });
  assert.equal((await runMovedPage({ saved: empty })).els['old-data'].hidden, true);
  const used = JSON.stringify({ version: 1, people: [person({ shifts: [{ date: '2026-12-15', hours: 5 }] })], currentId: 'a' });
  const { els } = await runMovedPage({ saved: used });
  assert.equal(els['old-data'].hidden, false);
  assert.ok(els.save.listeners.click && els.delete.listeners.click);
  assert.equal((await runMovedPage({ saved: '{not json' })).els['old-data'].hidden, false, 'unreadable data is offered too');
});

test('the service worker and app versions match', () => {
  const sw = /const VERSION = '([^']+)'/.exec(read('sw.js'))[1];
  const app = /VERSION = '([^']+)'/.exec(read('js/version.js'))[1];
  assert.equal(sw, app);
});

test('no builds file is ever published or committed', () => {
  for (const f of walk(DOCS)) {
    assert.ok(!/builds/i.test(f), `${f} must not be in docs/`);
    assert.ok(!f.endsWith('.json'), `unexpected JSON file ${f} in docs/ (data must never be published)`);
  }
  let tracked = [];
  try {
    tracked = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split('\n');
  } catch { /* not a git checkout */ }
  for (const f of tracked) {
    if (/builds.*\.json$/i.test(f)) assert.equal(f, 'tests/fixtures/sample-builds.json', `${f} must not be committed`);
  }
  const ignore = readFileSync(join(ROOT, '.gitignore'), 'utf8');
  assert.match(ignore, /^builds\.json$/m);
});

test('the fixture is the fake one', () => {
  const fx = JSON.parse(readFileSync(join(ROOT, 'tests', 'fixtures', 'sample-builds.json'), 'utf8'));
  assert.match(fx.about, /FAKE/);
});

test('index.html: noindex, iOS install tags, manifest, CSP', () => {
  const html = read('index.html');
  assert.match(html, /<meta name="robots" content="noindex/);
  assert.match(html, /<meta name="apple-mobile-web-app-capable" content="yes">/);
  assert.match(html, /<meta name="apple-mobile-web-app-status-bar-style" content="[^"]+">/);
  assert.match(html, /<meta name="apple-mobile-web-app-title" content="Makeline">/);
  assert.match(html, /<link rel="apple-touch-icon" href="icons\/apple-touch-icon.png">/);
  assert.match(html, /<link rel="manifest" href="manifest.webmanifest">/);
  assert.match(html, /viewport-fit=cover/);
  assert.match(html, /Content-Security-Policy" content="default-src 'self'/);
});

test('robots.txt disallows everything', () => {
  assert.match(read('robots.txt'), /User-agent: \*\s+Disallow: \/\s*$/);
});

function pngSize(rel) {
  const b = readFileSync(join(DOCS, rel));
  assert.equal(b.toString('ascii', 1, 4), 'PNG', `${rel} is a PNG`);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

test('manifest: standalone, relative start_url/scope for a sub-path, icons incl. maskable', () => {
  const m = JSON.parse(read('manifest.webmanifest'));
  assert.equal(m.name, 'Makeline Trainer');
  assert.equal(m.short_name, 'Makeline');
  assert.equal(m.display, 'standalone');
  assert.equal(m.start_url, './');
  assert.equal(m.scope, './');
  assert.ok(m.theme_color && m.background_color);
  for (const [size, purpose] of [['192x192', 'any'], ['512x512', 'any'], ['192x192', 'maskable'], ['512x512', 'maskable']]) {
    const icon = m.icons.find((i) => i.sizes === size && i.purpose === purpose);
    assert.ok(icon, `${purpose} ${size} icon`);
    const [w, h] = pngSize(icon.src);
    assert.equal(`${w}x${h}`, size, icon.src);
  }
  assert.deepEqual(pngSize('icons/apple-touch-icon.png'), [180, 180]);
});

test('no external network calls, fonts or CDNs in the app', () => {
  const allowed = [/^http:\/\/www\.w3\.org\/2000\/svg$/, /^https:\/\/github\.com\/?/];
  for (const f of walk(DOCS)) {
    if (!/\.(js|css|html|webmanifest)$/.test(f)) continue;
    for (const m of read(f).matchAll(/https?:\/\/[^\s'"`)<>]+/g)) {
      assert.ok(allowed.some((re) => re.test(m[0])), `${f} references ${m[0]}`);
    }
  }
  assert.ok(!/@import|url\(\s*['"]?https?:/.test(read('css/app.css')));
});

test('the VAPID public key looks right (uncompressed P-256 point)', () => {
  const key = /VAPID_PUBLIC_KEY = '([^']+)'/.exec(read('js/config.js'))[1];
  const bytes = Buffer.from(key, 'base64url');
  assert.equal(bytes.length, 65);
  assert.equal(bytes[0], 4);
});

test('push handler constants match the app', () => {
  const db = read('js/db.js');
  const push = read('sw-push.js');
  for (const [name, value] of [['DB_NAME', 'makeline'], ['STORE', 'kv'], ['SNAPSHOT_KEY', 'notify'], ['DATA_CACHE', 'makeline-data-v1'], ['SNAPSHOT_URL', '__notify.json']]) {
    assert.match(db, new RegExp(`export const ${name} = '${value.replace('.', '\\.')}'`));
    assert.match(push, new RegExp(`${name}: '${value.replace('.', '\\.')}'`));
  }
  assert.match(read('sw.js'), /importScripts\('sw-push\.js'\)/);
  assert.ok(!/^\s*(import|export)\s/m.test(push), 'sw-push.js must stay a classic script');
});

test('the notifier workflow runs hourly at :17 and can be run by hand', () => {
  const wf = readFileSync(join(ROOT, '.github', 'workflows', 'quiz-notify.yml'), 'utf8');
  assert.match(wf, /cron: '17 \* \* \* \*'/);
  assert.match(wf, /workflow_dispatch:/);
  assert.match(wf, /secrets\.VAPID_PRIVATE_KEY/);
  assert.match(wf, /secrets\.PUSH_SUBSCRIPTION/);
  assert.match(wf, /actions: write/);
});

test('the app default times match the notifier default', async () => {
  const { DEFAULT_SCHEDULE } = await import('../../docs/js/config.js');
  const file = JSON.parse(readFileSync(join(ROOT, 'notifier', 'default-schedule.json'), 'utf8'));
  assert.deepEqual(DEFAULT_SCHEDULE, file);
});
