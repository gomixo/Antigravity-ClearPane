import test from 'node:test';
import assert from 'node:assert/strict';
import { ReviewStore } from '../dsh/src/client/review-store.mjs';
import { submitReview } from '../dsh/src/client/submit-review.mjs';
import { batchMessage } from '../src/session.mjs';

function review() {
  const store = new ReviewStore();
  store.syncDocument({ path: '/workspace/article.md', text: 'first paragraph', version: '1' });
  store.selectQuote({ quote: 'first', anchor: { start: { path: [0], offset: 0 }, end: { path: [0], offset: 5 } } });
  store.setCommentText('Clarify this paragraph');
  store.addComment();
  return store;
}

function acceptedSession(log = []) {
  return {
    beginSubmission(input) { log.push(['begin', input.text]); return { requestId: 'session-generated' }; },
    async prompt(content, mode, signal, requestId) {
      log.push(['prompt', content[0].text, mode, requestId]);
      return { ok: true, value: { accepted: true } };
    },
  };
}

test('DSH review adds drafts locally and accepts one batch without exposing intermediate comments', async () => {
  const store = review();
  const calls = [];
  assert.equal(store.getSnapshot().comments.length, 1);
  assert.equal(calls.length, 0);
  const result = await submitReview(store, acceptedSession(calls), { requestId: () => 'request-1' });
  assert.equal(result, 'sent');
  assert.deepEqual(calls.map(call => call[0]), ['begin', 'prompt']);
  assert.match(calls[0][1], /ClearPane 批量评论（1 条）/);
  assert.match(calls[0][1], /Clarify this paragraph/);
  assert.equal(calls[1][3], 'session-generated');
  assert.equal(store.getSnapshot().comments.length, 0);
  assert.equal(store.getSnapshot().phase, 'sent');
});

test('DSH review preserves comments after a definite rejection', async () => {
  const store = review();
  const session = {
    beginSubmission() { return { requestId: 'rejected-request' }; },
    async prompt() { return { ok: false, error: { code: 'session/agent-busy', message: 'Busy' } }; },
  };
  assert.equal(await submitReview(store, session), 'rejected');
  assert.equal(store.getSnapshot().comments.length, 1);
  assert.equal(store.getSnapshot().notice.text, 'Busy');
  assert.equal(store.getSnapshot().pending.requestId, 'rejected-request');
  assert.equal(store.getSnapshot().pending.registered, true);
});

test('DSH review retries an uncertain batch with the same request identity', async () => {
  const store = review();
  const ids = [];
  let submissions = 0;
  let attempt = 0;
  const session = {
    beginSubmission() { submissions++; return { requestId: 'stable-request' }; },
    async prompt(_content, _mode, signal, requestId) {
      ids.push(requestId);
      if (++attempt === 1) {
        return new Promise(resolve => signal.addEventListener('abort', () => resolve({ ok: false, error: { code: 'gateway/cancelled' } }), { once: true }));
      }
      return { ok: true, value: { accepted: true } };
    },
  };
  const options = { timeoutMs: 1, requestId: () => 'unused-placeholder' };
  assert.equal(await submitReview(store, session, options), 'uncertain');
  assert.equal(store.getSnapshot().comments.length, 1);
  assert.equal(store.getSnapshot().phase, 'uncertain');
  store.unlock();
  assert.equal(await submitReview(store, session, options), 'sent');
  assert.deepEqual(ids, ['stable-request', 'stable-request']);
  assert.equal(submissions, 1);
});

test('DSH review treats an edited uncertain batch as a new submission with a new request identity', async () => {
  const store = review();
  const ids = [];
  const messages = [];
  let submissions = 0;
  let attempt = 0;
  const session = {
    beginSubmission() { submissions++; return { requestId: `submission-${submissions}` }; },
    async prompt(content, _mode, signal, requestId) {
      ids.push(requestId);
      messages.push(content[0].text);
      if (++attempt === 1) {
        return new Promise(resolve => signal.addEventListener('abort', () => resolve({ ok: false, error: { code: 'gateway/cancelled' } }), { once: true }));
      }
      return { ok: true, value: { accepted: true } };
    },
  };
  assert.equal(await submitReview(store, session, { timeoutMs: 1 }), 'uncertain');
  store.unlock();
  store.editComment(0, 'Changed after checking the session');
  assert.equal(store.getSnapshot().pending, null);
  assert.equal(await submitReview(store, session, { timeoutMs: 1 }), 'sent');
  assert.deepEqual(ids, ['submission-1', 'submission-2']);
  assert.equal(submissions, 2);
  assert.notEqual(messages[0], messages[1]);
  assert.match(messages[1], /Changed after checking the session/);
});

test('DSH review preserves comment text while reselecting an invalidated quote', () => {
  const store = review();
  store.setCommentText('Keep this unadded text');
  store.selectQuote({ quote: 'first', anchor: null });
  store.setCommentText('Keep this unadded text');
  store.syncDocument({ path: '/workspace/article.md', text: 'new content', version: '2' });
  assert.equal(store.getSnapshot().draft.valid, false);
  store.closeDraft();
  assert.equal(store.getSnapshot().draft, null);
  assert.equal(store.getSnapshot().commentText, 'Keep this unadded text');
  store.selectQuote({ quote: 'new', anchor: null });
  store.closeDraft();
  assert.equal(store.getSnapshot().commentText, 'Keep this unadded text');
});

test('DSH review marks old snapshots and invalidates an unadded quote after a source change', () => {
  const store = review();
  store.selectQuote({ quote: 'paragraph', anchor: null });
  store.syncDocument({ path: '/workspace/article.md', text: 'rewritten paragraph', version: '2' });
  assert.equal(store.getSnapshot().comments[0].sourceChanged, true);
  assert.equal(store.getSnapshot().draft.valid, false);
  assert.throws(() => store.addComment(), /review.invalidQuote/);
  assert.match(batchMessage(store.getSnapshot().comments), /来源已变化/);
});

test('DSH review locks edits while sending and validates batch size', () => {
  const store = review();
  store.beginSend('request-1');
  store.setInstruction('must not change');
  store.removeComment(0);
  assert.equal(store.getSnapshot().comments.length, 1);
  assert.equal(store.getSnapshot().instruction, '');
  store.uncertainSend();
  assert.throws(() => store.beginSend('request-2'), /review.uncertain/);

  const large = new ReviewStore();
  large.syncDocument({ path: '/workspace/article.md', text: 'x'.repeat(9000) + 'y'.repeat(9000), version: '1' });
  large.selectQuote({ quote: 'x'.repeat(8000), anchor: null });
  large.setCommentText('x'.repeat(4000));
  large.addComment();
  large.selectQuote({ quote: 'y'.repeat(8000), anchor: null });
  large.setCommentText('y');
  large.addComment();
  assert.equal(large.batchError(), 'review.messageTooLong');
});

test('DSH review reuses the request identity for an unchanged definitely rejected batch', async () => {
  const store = review();
  const ids = [];
  let submissions = 0;
  let attempt = 0;
  const session = {
    beginSubmission() { submissions++; return { requestId: `rejected-${submissions}` }; },
    async prompt(_content, _mode, _signal, requestId) {
      ids.push(requestId);
      return ++attempt === 1
        ? { ok: false, error: { code: 'session/agent-busy', message: 'Busy' } }
        : { ok: true, value: { accepted: true } };
    },
  };
  assert.equal(await submitReview(store, session), 'rejected');
  assert.equal(await submitReview(store, session), 'sent');
  assert.deepEqual(ids, ['rejected-1', 'rejected-1']);
  assert.equal(submissions, 1);
});

test('DSH review clears a successful notice without touching other feedback', () => {
  const store = review();
  store.beginSend('request-1');
  store.acceptSend();
  assert.equal(store.getSnapshot().phase, 'sent');
  assert.equal(typeof store.clearSuccess, 'function');
  store.clearSuccess();
  assert.equal(store.getSnapshot().phase, 'idle');
  assert.equal(store.getSnapshot().notice, null);
});

test('DSH review never sends or clears an old batch after the target session changes', async () => {
  const store = review();
  let calls = 0;
  const session = {
    sessionId: 'session-new',
    beginSubmission() { calls++; return { requestId: 'wrong-target' }; },
    async prompt() { calls++; return { ok: true, value: { accepted: true } }; },
  };
  assert.equal(await submitReview(store, session, { targetSessionId: 'session-old' }), 'rejected');
  assert.equal(calls, 0);
  assert.equal(store.getSnapshot().comments.length, 1);
  assert.equal(store.getSnapshot().phase, 'error');
  assert.equal(store.getSnapshot().notice.key, 'review.sessionChanged');
});

test('DSH review refuses a same-tab file switch while comments are pending', () => {
  const store = review();
  const result = store.syncDocument({ path: '/workspace/other.md', text: 'other', version: '1' });
  assert.equal(result, false);
  assert.equal(store.getSnapshot().path, '/workspace/article.md');
  assert.equal(store.getSnapshot().comments[0].sourceChanged, false);
});
