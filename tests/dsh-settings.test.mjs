import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS, loadSettings, normalizeSettings, saveSettings } from '../dsh/src/client/settings.mjs';

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: key => { map.delete(key); },
    dump: () => Object.fromEntries(map),
  };
}

test('DSH typography settings normalize, persist and recover with the original ranges', () => {
  assert.deepEqual(normalizeSettings(null), { ...DEFAULT_SETTINGS });
  assert.deepEqual(normalizeSettings({ fontSize: 22, lineHeight: 2.2, colorMode: 'dark' }), { fontSize: 22, lineHeight: 2.2, colorMode: 'dark' });
  assert.deepEqual(normalizeSettings({ fontSize: 14, lineHeight: 1.4, colorMode: 'light' }), { fontSize: 14, lineHeight: 1.4, colorMode: 'light' });
  for (const data of [
    { fontSize: 13, lineHeight: 1.8 }, { fontSize: 23, lineHeight: 1.8 }, { fontSize: 16.5, lineHeight: 1.8 },
    { fontSize: 16, lineHeight: 1.3 }, { fontSize: 16, lineHeight: 2.3 }, { fontSize: 16, lineHeight: NaN },
    { colorMode: 'auto' }, { colorMode: '' }, { colorMode: null }, { colorMode: 1 },
  ]) assert.deepEqual(normalizeSettings(data), { ...DEFAULT_SETTINGS }, JSON.stringify(data));
  assert.deepEqual(normalizeSettings({ fontSize: 18, lineHeight: 2.04, colorMode: 'system', comment: 'dropped' }),
    { fontSize: 18, lineHeight: 2, colorMode: 'system' });

  const storage = memoryStorage();
  assert.deepEqual(loadSettings(storage), { ...DEFAULT_SETTINGS });
  assert.equal(saveSettings({ fontSize: 20, lineHeight: 2, colorMode: 'dark' }, storage), true);
  assert.deepEqual(loadSettings(storage), { fontSize: 20, lineHeight: 2, colorMode: 'dark' });
  assert.deepEqual(JSON.parse(storage.dump()['clearpane-dsh:settings:v1']), { fontSize: 20, lineHeight: 2, colorMode: 'dark' });

  assert.deepEqual(loadSettings(memoryStorage({ 'clearpane-dsh:settings:v1': 'not json' })), { ...DEFAULT_SETTINGS });
  assert.deepEqual(loadSettings(memoryStorage({ 'clearpane-dsh:settings:v1': JSON.stringify({ fontSize: 99 }) })), { ...DEFAULT_SETTINGS });
  assert.equal(loadSettings(null).fontSize, DEFAULT_SETTINGS.fontSize);
  assert.equal(saveSettings({ fontSize: 16, lineHeight: 1.8, colorMode: 'system' }, null), false);
  const throwing = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  assert.deepEqual(loadSettings(throwing), { ...DEFAULT_SETTINGS });
  assert.equal(saveSettings({ fontSize: 16, lineHeight: 1.8, colorMode: 'system' }, throwing), false);
});
