import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { renderDiagrams, renderMarkdown } from '../../../src/render.mjs';
import { loadImages } from '../../../src/images.mjs';
import { saveRange } from '../../../src/anchors.mjs';
import { batchMessage, COMMENT_LIMIT, MESSAGE_LIMIT, QUOTE_LIMIT, pathKey } from '../../../src/session.mjs';
import { isMac, isSubmitShortcut } from '../../../src/shortcuts.mjs';
import { ReviewStore } from './review-store.mjs';
import { submitReview } from './submit-review.mjs';
import { readImage } from './read-image.mjs';
import { loadReviewState, saveReviewState } from './review-storage.mjs';
import { loadSettings, saveSettings } from './settings.mjs';
import { resourceChangeBlocked, shouldHoldDocument } from './document-gate.mjs';

const stores = new Map();

export function clearReviewStores() { stores.clear(); }

function storeFor(key, signal) {
  let entry = stores.get(key);
  if (!entry) {
    const restored = loadReviewState(key);
    const store = new ReviewStore(restored.state);
    store.persistent = restored.persistent;
    store.subscribe(() => { store.persistent = saveReviewState(key, store.getSnapshot()); });
    entry = { store, signals: new Set() };
    stores.set(key, entry);
  }
  entry.signals.add(signal);
  const release = () => {
    entry.signals.delete(signal);
    if (!entry.signals.size && stores.get(key) === entry) stores.delete(key);
  };
  if (signal.aborted) release();
  else signal.addEventListener('abort', release, { once: true });
  return entry.store;
}

export function ClearPaneBody({
  content, resourceAddress, useResource, useTabInfo, sessionId, t, sessions, remote,
}) {
  const { tab } = useTabInfo();
  const activeReviewRef = useRef(null);
  if (activeReviewRef.current === null) {
    activeReviewRef.current = { resourceAddress, sessionId, store: storeFor(resourceAddress, tab.signal) };
  } else {
    const active = activeReviewRef.current;
    const commentCount = active.store.getSnapshot().comments.length;
    const resourceBlocked = resourceChangeBlocked(active.resourceAddress, resourceAddress, commentCount);
    const sessionBlocked = active.sessionId !== sessionId && commentCount > 0;
    if (!resourceBlocked && !sessionBlocked && (active.resourceAddress !== resourceAddress || active.sessionId !== sessionId)) {
      activeReviewRef.current = {
        resourceAddress, sessionId,
        store: active.resourceAddress === resourceAddress ? active.store : storeFor(resourceAddress, tab.signal),
      };
    }
  }
  const store = activeReviewRef.current.store;
  const reviewSessionId = activeReviewRef.current.sessionId;
  const fileChangeBlocked = activeReviewRef.current.resourceAddress !== resourceAddress;
  const sessionChanged = reviewSessionId !== sessionId;
  const reviewBlocked = fileChangeBlocked || sessionChanged;
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const resource = useResource(resourceAddress);
  const resourcePath = resource.value?.absolutePath ?? '';
  const incomingText = content.kind === 'text' ? content.text : '';
  const incomingVersion = resource.value?.version;
  const incomingEof = content.kind === 'text' && content.eof;
  const locked = state.phase === 'sending' || state.phase === 'uncertain';
  const rootRef = useRef(null);
  const articleRef = useRef(null);
  const dialogRef = useRef(null);
  const commentRef = useRef(null);
  const pendingRef = useRef(null);
  const noticeTimer = useRef(null);
  const presentedRef = useRef(null);
  const [selection, setSelection] = useState(null);
  const [selectionIssue, setSelectionIssue] = useState('review.selectPrompt');
  const [batchOpen, setBatchOpen] = useState(false);
  const [localNotice, setLocalNotice] = useState('');
  const [prefs, setPrefs] = useState(() => loadSettings());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [hostDark, setHostDark] = useState(() => document.body?.hasAttribute('data-ds-dark-theme') ?? false);
  const sameDocument = !reviewBlocked && !!resourcePath && !!state.path && pathKey(resourcePath) === pathKey(state.path);
  const holdDocument = shouldHoldDocument({
    selection: !!selection, draftOpen: !!state.draft, batchOpen, locked, fileChangeBlocked: reviewBlocked, sameDocument,
  });
  const incoming = { path: resourcePath, text: incomingText, version: incomingVersion, eof: incomingEof };
  if (presentedRef.current === null || !holdDocument) presentedRef.current = incoming;
  const presented = presentedRef.current;
  const documentPath = presented.path;
  const version = presented.version;
  const text = presented.text;
  const ready = presented.eof && !!documentPath;
  const rendered = useMemo(() => renderMarkdown(text), [text]);
  const mac = isMac(navigator.userAgentData?.platform ?? navigator.platform);
  const colorMode = prefs.colorMode === 'system' ? (hostDark ? 'dark' : 'light') : prefs.colorMode;
  const updatePrefs = next => {
    const value = { fontSize: next.fontSize, lineHeight: next.lineHeight, colorMode: next.colorMode };
    setPrefs(value);
    saveSettings(value);
  };

  useEffect(() => {
    if (holdDocument && !fileChangeBlocked) return;
    store.syncDocument({ path: resourcePath, text: incomingText, version: incomingVersion });
  }, [store, resourcePath, incomingText, incomingVersion, holdDocument, fileChangeBlocked, state.comments.length, state.path]);

  useEffect(() => {
    const article = articleRef.current;
    if (!article) return undefined;
    let active = true;
    void renderDiagrams(article, rendered.diagrams, () => active, () => {}).catch(() => {});
    return () => { active = false; };
  }, [rendered]);

  useEffect(() => {
    if (!articleRef.current || !documentPath) return undefined;
    return loadImages(articleRef.current, documentPath,
      (path, options) => readImage(remote, reviewSessionId, documentPath, options), () => {});
  }, [remote, reviewSessionId, documentPath, rendered]);

  useEffect(() => {
    if (ready && !state.draft && !locked) return undefined;
    setSelection(null);
    setSelectionIssue('review.selectPrompt');
    return undefined;
  }, [ready, state.draft, locked, resourceAddress]);

  useEffect(() => {
    if (!ready || state.draft || locked) return undefined;
    const update = () => {
      const current = document.getSelection();
      const range = current?.rangeCount && !current.isCollapsed ? current.getRangeAt(0) : null;
      const article = articleRef.current;
      if (!range || !article?.contains(range.startContainer) || !article.contains(range.endContainer)) {
        setSelection(null);
        setSelectionIssue('review.selectPrompt');
        return;
      }
      if ([...article.querySelectorAll('[data-no-comment]')].some(node => range.intersectsNode(node))) {
        setSelection(null);
        setSelectionIssue('review.generatedSelection');
        return;
      }
      const quote = range.toString();
      if (!quote.trim()) {
        setSelection(null);
        setSelectionIssue('review.selectPrompt');
        return;
      }
      if (quote.length > QUOTE_LIMIT) {
        setSelection(null);
        setSelectionIssue('review.quoteTooLong');
        return;
      }
      try {
        const anchor = saveRange(article, range);
        const rect = range.getBoundingClientRect();
        const rootRect = rootRef.current?.getBoundingClientRect();
        const position = rootRect && rect.width + rect.height > 0 ? {
          top: rect.bottom - rootRect.top + 6,
          left: Math.max(8, Math.min(rect.left - rootRect.left, rootRect.width - 104)),
        } : null;
        setSelection({ quote, anchor, position });
        setSelectionIssue('review.selectionReady');
      } catch {
        setSelection(null);
        setSelectionIssue('review.selectPrompt');
      }
    };
    document.addEventListener('selectionchange', update);
    return () => document.removeEventListener('selectionchange', update);
  }, [ready, state.draft, locked, text]);

  useEffect(() => {
    if (state.draft) commentRef.current?.focus();
  }, [state.draft]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (batchOpen && !dialog.open) dialog.showModal();
    if (!batchOpen && dialog.open) dialog.close();
  }, [batchOpen]);

  useEffect(() => {
    if (state.phase !== 'sent') return undefined;
    const timer = setTimeout(() => store.clearSuccess(), 4000);
    return () => clearTimeout(timer);
  }, [store, state.phase]);

  useEffect(() => {
    const body = document.body;
    if (!body) return undefined;
    const observer = new MutationObserver(() => setHostDark(body.hasAttribute('data-ds-dark-theme')));
    observer.observe(body, { attributes: true, attributeFilter: ['data-ds-dark-theme'] });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!settingsOpen) return undefined;
    const close = event => {
      if (event.type === 'keydown' ? event.key === 'Escape' : !event.target.closest('.clearpane-settings-wrap')) {
        setSettingsOpen(false);
      }
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, [settingsOpen]);

  useEffect(() => () => {
    clearTimeout(noticeTimer.current);
    dialogRef.current?.close();
  }, []);

  const stateNotice = state.notice ?? (state.phase === 'sending' ? { key: 'review.sending' } : null);
  const notice = sessionChanged ? t('review.sessionChanged') : fileChangeBlocked ? t('review.fileChangeBlocked') : stateNotice?.key
    ? t(stateNotice.key) : stateNotice?.text ?? '';
  const batchError = store.batchError();
  const flash = message => {
    clearTimeout(noticeTimer.current);
    setLocalNotice(message);
    noticeTimer.current = setTimeout(() => setLocalNotice(''), 3000);
  };
  const commentSelection = () => {
    if (!selection) return;
    try {
      store.selectQuote(selection);
      document.getSelection()?.removeAllRanges();
      setSelection(null);
    } catch (error) { store.fail(error.reviewKey || 'review.rejected'); }
  };
  const addComment = event => {
    event.preventDefault();
    try {
      store.addComment();
      pendingRef.current?.focus();
      flash(t('review.added'));
    } catch (error) { store.fail(error.reviewKey || 'review.rejected'); }
  };
  const closeDraft = () => {
    store.closeDraft();
    articleRef.current?.focus();
  };
  const reselectQuote = () => {
    store.closeDraft();
    articleRef.current?.focus();
  };
  const removeComment = index => {
    if (!window.confirm(t('review.removeConfirm'))) return;
    store.removeComment(index);
    requestAnimationFrame(() => {
      const items = dialogRef.current?.querySelectorAll('.clearpane-batch-item textarea');
      const target = items?.[Math.min(index, (items?.length ?? 1) - 1)] || dialogRef.current?.querySelector('button');
      target?.focus();
    });
  };
  const clearComments = () => {
    if (window.confirm(t('review.clearConfirm'))) store.clearComments();
  };
  const send = event => {
    event.preventDefault();
    if (sessionChanged) {
      store.fail('review.sessionChanged');
      return;
    }
    if (store.batchError()) return;
    void submitReview(store, sessions.binding(sessionId)?.session, { targetSessionId: reviewSessionId });
  };
  const copyLink = async event => {
    const button = event.target.closest('.copy-link');
    if (!button || !articleRef.current?.contains(button)) return;
    try {
      await navigator.clipboard.writeText(button.dataset.copyUrl);
      flash(t('review.linkCopied'));
    } catch { flash(t('review.copyFailed')); }
  };
  const shortcut = event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeDraft();
    }
    if (isSubmitShortcut(event, mac)) {
      event.preventDefault();
      event.currentTarget.requestSubmit();
    }
  };

  return (
    <div className="clearpane-root" ref={rootRef} data-clearpane data-loaded={ready || undefined} data-color-mode={colorMode}
      style={{ '--clearpane-font-size': `${prefs.fontSize}px`, '--clearpane-line-height': String(prefs.lineHeight) }}>
      <style>{__CLEARPANE_CSS__}</style>
      <div className="clearpane-toolbar">
        <span className="clearpane-brand">ClearPane</span>
        <span className="clearpane-spacer" />
        <button type="button" onClick={commentSelection} disabled={!selection || locked || !ready || !!state.draft}>
          {t('review.commentSelection')}
        </button>
        <button type="button" ref={pendingRef} className={state.comments.length ? 'clearpane-pending' : ''}
          aria-label={t('review.pendingAria', { count: state.comments.length })} onClick={() => setBatchOpen(true)}>
          {t('review.pending')} <span className="clearpane-count" aria-live="polite">{state.comments.length}</span>
        </button>
        <div className="clearpane-settings-wrap">
          <button type="button" className="clearpane-settings-toggle" aria-label={t('settings.toggle')}
            aria-expanded={settingsOpen} onClick={() => setSettingsOpen(open => !open)}>⚙</button>
          {settingsOpen && (
            <div className="clearpane-settings" role="group" aria-label={t('settings.title')}>
              <label htmlFor={`clearpane-color-mode-${tab.id}`}>{t('settings.colorMode')}</label>
              <select id={`clearpane-color-mode-${tab.id}`} value={prefs.colorMode}
                onChange={event => updatePrefs({ ...prefs, colorMode: event.target.value })}>
                <option value="system">{t('settings.system')}</option>
                <option value="light">{t('settings.light')}</option>
                <option value="dark">{t('settings.dark')}</option>
              </select>
              <label htmlFor={`clearpane-font-size-${tab.id}`}>
                {t('settings.fontSize')}<span className="clearpane-settings-value">{prefs.fontSize} px</span>
              </label>
              <input id={`clearpane-font-size-${tab.id}`} type="range" min="14" max="22" step="1" value={prefs.fontSize}
                onChange={event => updatePrefs({ ...prefs, fontSize: Number(event.target.value) })} />
              <label htmlFor={`clearpane-line-height-${tab.id}`}>
                {t('settings.lineHeight')}<span className="clearpane-settings-value">{prefs.lineHeight.toFixed(1)}</span>
              </label>
              <input id={`clearpane-line-height-${tab.id}`} type="range" min="1.4" max="2.2" step="0.1" value={prefs.lineHeight}
                onChange={event => updatePrefs({ ...prefs, lineHeight: Number(event.target.value) })} />
            </div>
          )}
        </div>
      </div>

      {(notice || localNotice) && (
        <p className={`clearpane-notice ${state.phase === 'error' || state.phase === 'uncertain' || reviewBlocked ? 'is-error' : ''}`} role="status">
          {notice || localNotice}
        </p>
      )}
      {(state.comments.length > 0 || state.draft || state.commentText) && (
        <p className={store.persistent ? 'clearpane-storage' : 'clearpane-volatile'}>
          {t(store.persistent ? 'review.storageLocal' : 'review.storageFailed')}
        </p>
      )}
      {ready && !state.draft && <p className="clearpane-selection-help">{t(locked ? 'review.locked' : selectionIssue)}</p>}
      {holdDocument && !reviewBlocked && <p className="clearpane-hint">{t('review.refreshPaused')}</p>}
      {!ready && content.kind === 'text' && !content.eof && <p className="clearpane-hint" role="status">{t('review.waitForDocument')}</p>}

      {state.draft && (
        <form className="clearpane-comment" onSubmit={addComment} onKeyDown={shortcut}>
          <div className="clearpane-heading">
            <strong>{t('review.selectionComment')}</strong>
            <button type="button" onClick={closeDraft} disabled={locked}>{t('review.cancel')}</button>
          </div>
          <blockquote>{state.draft.quote}</blockquote>
          {!state.draft.valid && (
            <div className="clearpane-inline-action">
              <p className="clearpane-error" role="status">{t('review.invalidQuote')}</p>
              <button type="button" onClick={reselectQuote}>{t('review.reselect')}</button>
            </div>
          )}
          <p className="clearpane-hint">{t('review.draftHelp')}</p>
          <label htmlFor={`clearpane-comment-${tab.id}`}>{t('review.yourComment')}</label>
          <textarea id={`clearpane-comment-${tab.id}`} ref={commentRef} rows={3} maxLength={COMMENT_LIMIT}
            value={state.commentText} disabled={locked} onChange={event => store.setCommentText(event.target.value)}
            placeholder={t('review.commentPlaceholder')} />
          <div className="clearpane-form-footer">
            <span>{state.commentText.length} / {COMMENT_LIMIT}</span>
            <button type="submit" className="clearpane-primary" disabled={locked || !state.draft.valid || !state.commentText.trim()}>
              {t('review.addComment')}
            </button>
          </div>
        </form>
      )}

      {ready && !state.draft && !locked && selection?.position && (
        <button type="button" className="clearpane-floating-comment"
          style={{ top: `${selection.position.top}px`, left: `${selection.position.left}px` }}
          onMouseDown={event => event.preventDefault()} onClick={commentSelection}>
          {t('review.commentSelection')}
        </button>
      )}
      <article ref={articleRef} className="clearpane-document" onClick={copyLink}
        tabIndex={0} aria-label={t('review.documentArea')} dangerouslySetInnerHTML={{ __html: rendered.html }} />
      {content.kind === 'text' && content.eof && !text && <p className="clearpane-empty">{t('review.emptyDocument')}</p>}

      <dialog ref={dialogRef} className="clearpane-dialog" aria-labelledby={`clearpane-batch-${tab.id}`}
        onCancel={event => { event.preventDefault(); setBatchOpen(false); }} onClose={() => setBatchOpen(false)}>
        <form onSubmit={send}>
          <div className="clearpane-heading">
            <strong id={`clearpane-batch-${tab.id}`}>{t('review.batchTitle')}</strong>
            <button type="button" onClick={() => setBatchOpen(false)}>{t('review.close')}</button>
          </div>
          <p className="clearpane-hint">{t('review.batchHelp')}</p>
          <div className="clearpane-batch-list">
            {state.comments.map((item, index) => (
              <section className="clearpane-batch-item" key={`${index}-${item.path}`}>
                <details>
                  <summary>{t('review.quoteFrom', { index: index + 1 })}</summary>
                  <p className="clearpane-path">{item.path}</p>
                  <blockquote>{item.quote}</blockquote>
                  {item.sourceChanged && <p className="clearpane-hint">{t('review.sourceChanged')}</p>}
                </details>
                <label htmlFor={`clearpane-edit-${tab.id}-${index}`}>{t('review.editComment', { index: index + 1 })}</label>
                <textarea id={`clearpane-edit-${tab.id}-${index}`} rows={2} maxLength={COMMENT_LIMIT}
                  value={item.comment} disabled={locked} onChange={event => store.editComment(index, event.target.value)} />
                <button type="button" disabled={locked} onClick={() => removeComment(index)}>{t('review.remove')}</button>
              </section>
            ))}
            {!state.comments.length && <p className="clearpane-empty">{t('review.noComments')}</p>}
          </div>
          <label htmlFor={`clearpane-instruction-${tab.id}`}>{t('review.instruction')}</label>
          <textarea id={`clearpane-instruction-${tab.id}`} rows={2} maxLength={COMMENT_LIMIT}
            placeholder={t('review.instructionPlaceholder')} value={state.instruction}
            disabled={locked} onChange={event => store.setInstruction(event.target.value)} />
          <p className="clearpane-hint">{t('review.batchSize', {
            size: state.comments.length ? batchMessage(state.comments, state.instruction).length : 0,
            max: MESSAGE_LIMIT, instruction: state.instruction.length, limit: COMMENT_LIMIT,
          })}</p>
          {batchError && !!state.comments.length && <p className="clearpane-error" role="status">{t(batchError)}</p>}
          {notice && <p className={state.phase === 'error' || state.phase === 'uncertain' ? 'clearpane-error' : 'clearpane-hint'} role="status">{notice}</p>}
          {state.phase === 'uncertain' && (
            <button type="button" onClick={() => store.unlock()}>{t('review.unlock')}</button>
          )}
          <div className="clearpane-dialog-actions">
            <button type="button" disabled={locked || !state.comments.length} onClick={clearComments}>{t('review.clear')}</button>
            <button type="submit" className="clearpane-primary" disabled={!!batchError || sessionChanged}>
              {state.phase === 'sending' ? t('review.sending') : state.pending ? t('review.retry') : t('review.send')}
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
