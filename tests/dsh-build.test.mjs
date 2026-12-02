import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const packageJson = JSON.parse(await readFile(new URL('../dsh/package.json', import.meta.url), 'utf8'));
const code = await readFile(new URL('../dsh/client.js', import.meta.url), 'utf8');

function loadClient() {
  let registration;
  const window = { __ModuleLoader__: { load(value) { registration = value; } } };
  runInNewContext(code, { window, console, URL, Blob, Response, AbortController, setTimeout, clearTimeout });
  assert.equal(registration.id, '@local/clearpane-dsh');
  const React = { createElement: () => null, Fragment: Symbol('Fragment') };
  return registration.factory(name => {
    assert.equal(name, 'react');
    return React;
  });
}

test('DSH bundle registers a Markdown renderer and document slot without a Host service', () => {
  const client = loadClient();
  assert.equal([...client.inject].join(','), 'slots,locale,documentPreviews,sessions,remote,remote.workspaceFiles');
  const effects = [];
  const registrations = [];
  let definition;
  const ctx = {
    locale: { bind: () => key => key, register: (...args) => { registrations.push(args); return () => {}; } },
    documentPreviews: { register(value) { definition = value; return () => {}; } },
    slots: {
      inject: (_name, callback) => callback(),
      register: (...args) => { registrations.push(args); return () => {}; },
    },
    effect(callback) { effects.push(callback()); return () => {}; },
    sessions: {}, remote: {},
  };
  client.apply(ctx);
  assert.equal(definition.extensions.join(','), 'md,markdown');
  assert.equal(definition.priority, 'extension');
  assert.equal(definition.loading, 'text-pages');
  assert.equal(definition.id, '@local/clearpane-dsh/markdown');
  assert.equal(effects.length, 4);
  assert.ok(registrations.some(([, component]) => typeof component === 'function'));
  for (const effect of effects) effect();
});

test('DSH client uses the installed Session binding signature', async () => {
  const source = await readFile(new URL('../dsh/src/client/ClearPaneBody.jsx', import.meta.url), 'utf8');
  assert.match(source, /sessions\.binding\(sessionId\)\?\.session/);
  assert.doesNotMatch(source, /sessions\.sessionOf\(sessionId\)/);
});

test('DSH package includes runtime, localized metadata and original icon', async () => {
  assert.equal(packageJson.dsh.bundle.patch, './cordis.patch.yml');
  assert.equal(packageJson.dsh.client.platform, 'web');
  for (const name of ['index.js', 'client.js', 'cordis.patch.yml', 'README.md', 'THIRD-PARTY-NOTICES.txt', 'icon.svg', 'locale/zh.json', 'locale/en.json']) {
    const content = await readFile(new URL(`../dsh/${name}`, import.meta.url), 'utf8');
    assert.ok(content.length > 0, name);
  }
  for (const locale of ['zh', 'en']) {
    const data = JSON.parse(await readFile(new URL(`../dsh/locale/${locale}.json`, import.meta.url), 'utf8'));
    assert.ok(data.meta.title);
    assert.match(data.meta.description, /ClearPane/i);
    assert.equal(data.meta.detail, undefined);
  }
  assert.match(await readFile(new URL('../dsh/icon.svg', import.meta.url), 'utf8'), /width="36" height="36" viewBox="0 0 36 36"/);
});
