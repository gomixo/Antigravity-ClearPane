import { batchMessage, COMMENT_LIMIT, MESSAGE_LIMIT, QUOTE_LIMIT, pathKey } from '../../../src/session.mjs';

const unlocked = phase => phase !== 'sending' && phase !== 'uncertain';
const noticeKey = key => ({ key });

class ReviewStoreError extends Error {
  constructor(key) {
    super(key);
    this.reviewKey = key;
  }
}

export function documentSignature(text) {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index++) hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
  return `${text.length}:${hash >>> 0}`;
}

export class ReviewStore {
  #listeners = new Set();
  #state;
  persistent = true;

  constructor(restored = null) {
    this.#state = {
      path: '', signature: '', version: undefined,
      comments: [], draft: null, commentText: '', instruction: '',
      phase: 'idle', notice: null, pending: null,
      ...(restored ?? {}),
    };
  }

  getSnapshot = () => this.#state;
  subscribe = listener => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  #patch(value) {
    this.#state = { ...this.#state, ...value };
    for (const listener of this.#listeners) listener();
  }

  syncDocument({ path, text, version }) {
    const previous = this.#state;
    if (!path) return true;
    if (previous.comments.length && previous.path && pathKey(previous.path) !== pathKey(path)) {
      if (unlocked(previous.phase)) this.#patch({ phase: 'error', notice: noticeKey('review.fileChangeBlocked') });
      return false;
    }
    const signature = documentSignature(text);
    if (previous.path === path && previous.signature === signature) {
      if (previous.version !== version) this.#patch({ version });
      return true;
    }
    const hadDocument = !!previous.path;
    this.#patch({
      path, signature, version,
      comments: hadDocument ? previous.comments.map(item => ({ ...item, sourceChanged: true })) : previous.comments,
      draft: previous.draft ? { ...previous.draft, valid: false } : null,
      pending: hadDocument && unlocked(previous.phase) ? null : previous.pending,
    });
    return true;
  }

  selectQuote({ quote, anchor }) {
    if (!unlocked(this.#state.phase)) throw new ReviewStoreError('review.locked');
    if (!this.#state.path || !quote.trim() || quote.length > QUOTE_LIMIT) throw new ReviewStoreError('review.invalidQuote');
    this.#patch({ draft: { quote, path: this.#state.path, anchor, valid: true }, notice: null, phase: 'idle' });
  }

  setCommentText(commentText) {
    if (!unlocked(this.#state.phase)) return;
    this.#patch({ commentText, phase: 'idle', notice: null });
  }

  setInstruction(instruction) {
    if (!unlocked(this.#state.phase)) return;
    this.#patch({ instruction, pending: null, phase: 'idle', notice: null });
  }

  closeDraft() {
    if (!unlocked(this.#state.phase)) return;
    this.#patch({ draft: null, phase: 'idle', notice: null });
  }

  addComment() {
    const { draft, commentText, comments, path } = this.#state;
    if (!unlocked(this.#state.phase)) throw new ReviewStoreError('review.locked');
    if (!draft?.valid || pathKey(draft.path) !== pathKey(path)) throw new ReviewStoreError('review.invalidQuote');
    if (!commentText.trim() || commentText.length > COMMENT_LIMIT) throw new ReviewStoreError('review.invalidComment');
    this.#patch({
      comments: [...comments, { ...draft, comment: commentText.trim(), sourceChanged: false }],
      draft: null, commentText: '', pending: null, phase: 'idle', notice: null,
    });
  }

  editComment(index, comment) {
    if (!unlocked(this.#state.phase) || !this.#state.comments[index]) return;
    const comments = this.#state.comments.map((item, at) => at === index ? { ...item, comment } : item);
    this.#patch({ comments, pending: null, phase: 'idle', notice: null });
  }

  removeComment(index) {
    if (!unlocked(this.#state.phase)) return;
    this.#patch({ comments: this.#state.comments.filter((_, at) => at !== index), pending: null, phase: 'idle', notice: null });
  }

  clearComments() {
    if (!unlocked(this.#state.phase)) return;
    this.#patch({ comments: [], pending: null, phase: 'idle', notice: null });
  }

  fail(key) {
    if (!unlocked(this.#state.phase)) return;
    this.#patch({ phase: 'error', notice: noticeKey(key) });
  }

  batchError() {
    const { comments, instruction, phase, path } = this.#state;
    if (phase === 'sending') return 'review.sending';
    if (phase === 'uncertain') return 'review.uncertain';
    if (!comments.length) return 'review.noComments';
    if (comments.some(item => pathKey(item.path) !== pathKey(path))) return 'review.fileChanged';
    if (comments.some(item => !item.comment.trim() || item.comment.length > COMMENT_LIMIT)) return 'review.invalidComment';
    if (instruction.length > COMMENT_LIMIT) return 'review.invalidInstruction';
    if (batchMessage(comments, instruction).length > MESSAGE_LIMIT) return 'review.messageTooLong';
    return '';
  }

  beginSend(requestId) {
    const error = this.batchError();
    if (error) throw new ReviewStoreError(error);
    const message = batchMessage(this.#state.comments, this.#state.instruction);
    const previous = this.#state.pending;
    const pending = previous?.message === message ? previous : { message, requestId, registered: false };
    this.#patch({ phase: 'sending', notice: null, pending });
    return pending;
  }

  identifySubmission(requestId) {
    if (this.#state.phase !== 'sending' || !this.#state.pending || !requestId) throw new ReviewStoreError('review.sessionUnavailable');
    const pending = { ...this.#state.pending, requestId, registered: true };
    this.#patch({ pending });
    return pending;
  }

  acceptSend() {
    if (this.#state.phase !== 'sending') return;
    this.#patch({ comments: [], instruction: '', pending: null, phase: 'sent', notice: noticeKey('review.accepted') });
  }

  rejectSend(notice = noticeKey('review.rejected')) {
    if (this.#state.phase !== 'sending') return;
    this.#patch({ phase: 'error', notice });
  }

  uncertainSend() {
    if (this.#state.phase !== 'sending') return;
    this.#patch({ phase: 'uncertain', notice: noticeKey('review.uncertain') });
  }

  clearSuccess() {
    if (this.#state.phase !== 'sent') return;
    this.#patch({ phase: 'idle', notice: null });
  }

  unlock() {
    if (this.#state.phase !== 'uncertain') return;
    this.#patch({ phase: 'idle', notice: null });
  }
}
