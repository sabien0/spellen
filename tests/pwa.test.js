import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const decoded = fileURLToPath(new URL('..', import.meta.url));

function listJs(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...listJs(p));
    else if (name.endsWith('.js')) out.push(p);
  }
  return out;
}

function cacheList() {
  const src = readFileSync(join(decoded, 'sw.js'), 'utf8');
  const m = src.match(/const APP_FILES = (\[[\s\S]*?\]);/);
  assert.ok(m, 'sw.js must define const APP_FILES = [...]');
  return JSON.parse(m[1].replace(/'/g, '"').replace(/,\s*\]/, ']'));
}

test('every file in the sw.js cache list exists on disk', () => {
  for (const f of cacheList()) {
    if (f === './') continue;
    assert.ok(existsSync(join(decoded, f)), `missing: ${f}`);
  }
});

test('every .js module under js/ is in the cache list', () => {
  const list = cacheList().map((f) => f.replace(/^\.\//, ''));
  for (const p of listJs(join(decoded, 'js'))) {
    const rel = relative(decoded, p).split(sep).join('/');
    assert.ok(list.includes(rel), `not cached: ${rel}`);
  }
});

test('cache list covers shell, manifest, css and icons', () => {
  const list = cacheList();
  for (const f of ['./', './index.html', './manifest.webmanifest', './css/app.css', './icons/icon-192.png', './icons/icon-512.png']) {
    assert.ok(list.includes(f), `not cached: ${f}`);
  }
});

test('manifest is valid JSON with both icons', () => {
  const m = JSON.parse(readFileSync(join(decoded, 'manifest.webmanifest'), 'utf8'));
  assert.equal(m.start_url, './');
  assert.equal(m.scope, './');
  assert.equal(m.display, 'standalone');
  assert.equal(m.theme_color, '#E0457B');
  assert.equal(m.background_color, '#FFF0F4');
  for (const size of ['192x192', '512x512']) {
    const icon = m.icons.find((i) => i.sizes === size);
    assert.ok(icon, `icon ${size}`);
    assert.equal(icon.type, 'image/png');
    assert.equal(icon.purpose, 'any maskable');
    assert.ok(existsSync(join(decoded, icon.src)), icon.src);
  }
});

test('index.html links the manifest and theme color', () => {
  const html = readFileSync(join(decoded, 'index.html'), 'utf8');
  assert.match(html, /rel="manifest" href="manifest\.webmanifest"/);
  assert.match(html, /name="theme-color" content="#E0457B"/);
});

test('text is not selectable, so a tap never opens a Google search', () => {
  const css = readFileSync(join(decoded, 'css/app.css'), 'utf8');
  const body = css.match(/^html, body \{([^}]*)\}/m);
  assert.ok(body, 'app.css must style html, body');
  assert.match(body[1], /(^|\s)user-select: none;/);
  assert.doesNotMatch(css, /user-select:\s*(text|all|auto|contain)/);
});
