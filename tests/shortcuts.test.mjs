import test from 'node:test';
import assert from 'node:assert/strict';
import { isMac, isSubmitShortcut } from '../src/shortcuts.mjs';

test('Mac Command+Enter and legacy Control+Enter respect IME and modifier guards', () => {
  assert.equal(isMac('macOS'), true);
  assert.equal(isMac('MacIntel'), true);
  assert.equal(isMac('Win32'), false);
  const enter = { key: 'Enter', ctrlKey: false, metaKey: false };
  for (const mac of [false, true]) {
    assert.equal(isSubmitShortcut({ ...enter, ctrlKey: true }, mac), true);
    assert.equal(isSubmitShortcut({ ...enter, metaKey: true }, mac), mac);
    assert.equal(isSubmitShortcut(enter, mac), false);
    for (const modifier of ['altKey', 'shiftKey', 'isComposing', 'repeat']) {
      assert.equal(isSubmitShortcut({ ...enter, ctrlKey: true, [modifier]: true }, mac), false);
      assert.equal(isSubmitShortcut({ ...enter, metaKey: true, [modifier]: true }, mac), false);
    }
    assert.equal(isSubmitShortcut({ ...enter, ctrlKey: true, metaKey: true }, mac), false);
    assert.equal(isSubmitShortcut({ ...enter, key: 'a', ctrlKey: true }, mac), false);
  }
});
