import { COMMENT_LIMIT, MESSAGE_LIMIT, QUOTE_LIMIT } from '../../../src/session.mjs';

const PREFIX = 'clearpane-dsh:review:v1:';
const MAX_CHARS = 1_000_000;
const phases = new Set(['idle', 'sending', 'uncertain', 'sent', 'error']);
const validPath = value => typeof value === 'string' && value.length > 0 && value.length <= 32768;
const bounded = (value, limit, empty = false) => typeof value === 'string' && value.length <= limit && (empty || !!value.trim());

function commentValue(value, draft = false) {
  if (!value || typeof value !== 'object' || !validPath(value.path)
    || !bounded(value.quote, QUOTE_LIMIT) || typeof value.valid !== 'undefined' && typeof value.valid !== 'boolean') return null;
  if (draft) return { quote: value.quote, path: value.path, valid: value.valid === true };
  if (typeof value.comment !== 'string' || value.comment.length > COMMENT_LIMIT) return null;
  return { quote: value.quote, path: value.path, comment: value.comment, sourceChanged: value.sourceChanged === true };
}

function noticeValue(value) {
  if (value === null) return null;
  if (value && typeof value.key === 'string' && value.key.length <= 200) return { key: value.key };
  if (value && typeof value.text === 'string' && value.text.length <= 1000) return { text: value.text };
  return undefined;
}

function persistentState(state) {
  if (!state || typeof state !== 'object' || !validPath(state.path)
    || typeof state.signature !== 'string' || !/^\d+:\d+$/.test(state.signature)
    || !Array.isArray(state.comments) || state.comments.length > 1000
    || !bounded(state.commentText, COMMENT_LIMIT, true) || !bounded(state.instruction, COMMENT_LIMIT, true)
    || !phases.has(state.phase)) return null;
  const comments = [];
  for (const value of state.comments) {
    const comment = commentValue(value);
    if (!comment) return null;
    comments.push(comment);
  }
  const draft = state.draft === null ? null : commentValue(state.draft, true);
  if (state.draft !== null && !draft) return null;
  const notice = noticeValue(state.notice ?? null);
  if (notice === undefined) return null;
  let pending = null;
  if (state.pending !== null) {
    const value = state.pending;
    if (!value || !bounded(value.message, MESSAGE_LIMIT) || !bounded(value.requestId, 200)
      || typeof value.registered !== 'boolean') return null;
    pending = { message: value.message, requestId: value.requestId, registered: value.registered };
  }
  const restored = {
    path: state.path, signature: state.signature,
    version: typeof state.version === 'string' ? state.version : undefined,
    comments, draft, commentText: state.commentText, instruction: state.instruction,
    phase: state.phase, notice, pending,
  };
  if (restored.phase === 'sending') {
    restored.phase = 'uncertain';
    restored.notice = { key: 'review.uncertain' };
  }
  return restored;
}

function keyFor(key) { return PREFIX + encodeURIComponent(key); }

export function loadReviewState(key, storage = globalThis.localStorage) {
  if (!storage) return { state: null, persistent: false };
  let raw;
  try { raw = storage.getItem(keyFor(key)); }
  catch { return { state: null, persistent: false }; }
  if (raw === null) return { state: null, persistent: true };
  try {
    if (raw.length > MAX_CHARS) return { state: null, persistent: true };
    return { state: persistentState(JSON.parse(raw)), persistent: true };
  } catch {
    return { state: null, persistent: true };
  }
}

export function saveReviewState(key, state, storage = globalThis.localStorage) {
  if (!storage) return false;
  try {
    const hasDraft = state.comments.length || state.draft || state.commentText || state.instruction || state.pending;
    if (!hasDraft) {
      storage.removeItem(keyFor(key));
      return true;
    }
    const persistent = persistentState(state);
    if (!persistent) return false;
    const raw = JSON.stringify(persistent);
    if (raw.length > MAX_CHARS) return false;
    storage.setItem(keyFor(key), raw);
    return true;
  } catch {
    return false;
  }
}
