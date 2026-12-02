import test from 'node:test';
import assert from 'node:assert/strict';
import { loadReviewState, saveReviewState } from '../dsh/src/client/review-storage.mjs';
import { ReviewStore } from '../dsh/src/client/review-store.mjs';

class MemoryStorage {
  values = new Map();
  getItem(key) { return this.values.get(key) ?? null; }
  setItem(key, value) { this.values.set(key, String(value)); }
  removeItem(key) { this.values.delete(key); }
}

function state(overrides = {}) {
  return {
    path: '/workspace/article.md', signature: '15:123', version: '1',
    comments: [{ quote: 'first', path: '/workspace/article.md', comment: 'Clarify', sourceChanged: false }],
    draft: { quote: 'paragraph', path: '/workspace/article.md', valid: true, anchor: { private: true } },
    commentText: 'Draft text', instruction: 'Apply all', phase: 'uncertain',
    notice: { key: 'review.uncertain' },
    pending: { message: 'ClearPane batch', requestId: 'request-1', registered: true },
    text: 'must not be persisted', ...overrides,
  };
}

test('DSH review storage restores drafts and pending identity without document text or anchors', () => {
  const storage = new MemoryStorage();
  assert.equal(saveReviewState('resource-a', state(), storage), true);
  const loaded = loadReviewState('resource-a', storage);
  assert.equal(loaded.persistent, true);
  assert.equal(loaded.state.commentText, 'Draft text');
  assert.equal(loaded.state.pending.requestId, 'request-1');
  assert.equal(loaded.state.comments[0].sourceChanged, false);
  assert.equal(loaded.state.draft.anchor, undefined);
  assert.equal(loaded.state.text, undefined);
  assert.equal(JSON.stringify(storage.values).includes('must not be persisted'), false);
});

test('DSH review storage restores an interrupted sending phase as uncertain', () => {
  const storage = new MemoryStorage();
  saveReviewState('resource-a', state({ phase: 'sending', notice: null }), storage);
  const loaded = loadReviewState('resource-a', storage);
  assert.equal(loaded.state.phase, 'uncertain');
  assert.deepEqual(loaded.state.notice, { key: 'review.uncertain' });
});

test('DSH review storage rejects corrupt input and reports unavailable storage', () => {
  const storage = new MemoryStorage();
  storage.setItem('clearpane-dsh:review:v1:resource-a', '{broken');
  assert.equal(loadReviewState('resource-a', storage).state, null);
  const failing = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('full'); }, removeItem() {} };
  assert.equal(loadReviewState('resource-a', failing).persistent, false);
  assert.equal(saveReviewState('resource-a', state(), failing), false);
});

test('DSH restored document signature avoids false source changes after reload', () => {
  const initial = new ReviewStore();
  initial.syncDocument({ path: '/workspace/article.md', text: 'same content', version: '1' });
  initial.selectQuote({ quote: 'same', anchor: null });
  initial.setCommentText('Keep');
  initial.addComment();
  const storage = new MemoryStorage();
  saveReviewState('resource-a', initial.getSnapshot(), storage);
  const restored = new ReviewStore(loadReviewState('resource-a', storage).state);
  assert.equal(restored.syncDocument({ path: '/workspace/article.md', text: 'same content', version: '1' }), true);
  assert.equal(restored.getSnapshot().comments[0].sourceChanged, false);
});
