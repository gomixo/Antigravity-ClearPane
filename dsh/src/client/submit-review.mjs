const definiteRejections = new Set([
  'gateway/bad-request',
  'session/agent-busy',
  'session/attachment-invalid',
  'session/invalid-time-zone',
  'session/not-found',
  'session/writer-held',
]);

export async function submitReview(store, session, {
  timeoutMs = 15000,
  targetSessionId,
  requestId = () => crypto.randomUUID(),
  setTimer = setTimeout,
  clearTimer = clearTimeout,
} = {}) {
  let pending;
  try {
    if (targetSessionId !== undefined && session?.sessionId !== targetSessionId) {
      store.fail('review.sessionChanged');
      return 'rejected';
    }
    // A changed batch is a new submission; only an identical snapshot may reuse DSH's deduplication identity.
    pending = store.beginSend(requestId());
    if (!session) {
      store.rejectSend({ key: 'review.sessionUnavailable' });
      return 'rejected';
    }
    if (!pending.registered) {
      const submission = session.beginSubmission({ mode: 'queue', text: pending.message, attachments: [] });
      pending = store.identifySubmission(submission.requestId);
    }
  } catch (error) {
    store.rejectSend(error.reviewKey ? { key: error.reviewKey } : { text: error.message || 'Submission failed' });
    return 'rejected';
  }

  const controller = new AbortController();
  const timer = setTimer(() => controller.abort(), timeoutMs);
  try {
    const result = await session.prompt(
      [{ type: 'text', text: pending.message }], 'queue', controller.signal, pending.requestId,
    );
    if (result.ok) {
      store.acceptSend();
      return 'sent';
    }
    if (definiteRejections.has(result.error?.code)) {
      store.rejectSend({ text: result.error.message || 'Submission rejected' });
      return 'rejected';
    }
    store.uncertainSend();
    return 'uncertain';
  } catch {
    store.uncertainSend();
    return 'uncertain';
  } finally {
    clearTimer(timer);
  }
}
