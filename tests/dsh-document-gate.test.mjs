import test from 'node:test';
import assert from 'node:assert/strict';
import { resourceChangeBlocked, shouldHoldDocument } from '../dsh/src/client/document-gate.mjs';

const base = { selection: false, draftOpen: false, batchOpen: false, locked: false, fileChangeBlocked: false, sameDocument: true };

test('DSH document gate holds visible content during every active review interaction', () => {
  for (const key of ['selection', 'draftOpen', 'batchOpen', 'locked']) {
    assert.equal(shouldHoldDocument({ ...base, [key]: true }), true, key);
  }
  assert.equal(shouldHoldDocument(base), false);
});

test('DSH document gate blocks a pending-comment file switch but allows ordinary file changes', () => {
  assert.equal(shouldHoldDocument({ ...base, fileChangeBlocked: true, sameDocument: false }), true);
  assert.equal(shouldHoldDocument({ ...base, sameDocument: false }), false);
  assert.equal(shouldHoldDocument({ ...base, selection: true, sameDocument: false }), false);
});

test('DSH resource guard keeps the old store until its pending comments are handled', () => {
  assert.equal(resourceChangeBlocked('dsh-resource://file/session/s/a.md', 'dsh-resource://file/session/s/b.md', 1), true);
  assert.equal(resourceChangeBlocked('dsh-resource://file/session/s/a.md', 'dsh-resource://file/session/s/b.md', 0), false);
  assert.equal(resourceChangeBlocked('same', 'same', 2), false);
});
