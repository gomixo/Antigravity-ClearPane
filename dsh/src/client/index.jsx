import React from 'react';
import { ClearPaneBody, clearReviewStores } from './ClearPaneBody.jsx';
import { en, zh } from './locales.mjs';

export const inject = ['slots', 'locale', 'documentPreviews', 'sessions', 'remote', 'remote.workspaceFiles'];

export function apply(ctx) {
  const t = ctx.locale.bind('clearpane');
  const id = '@local/clearpane-dsh/markdown';
  ctx.effect(() => ctx.locale.register('clearpane', { zh, en }), 'clearpane: dictionaries');
  ctx.effect(() => ctx.documentPreviews.register({
    id, extensions: ['md', 'markdown'], priority: 'extension',
    title: () => t('viewer.label'), loading: 'text-pages', wrap: false,
  }), 'clearpane: Markdown renderer');
  const Body = props => <ClearPaneBody {...props} sessions={ctx.sessions} remote={ctx.remote} />;
  ctx.effect(() => ctx.slots.inject('sidebar.right.tab.document', () => ctx.slots.register(
    { name: 'sidebar.right.tab.document', key: id, locale: 'clearpane' }, Body,
  )), 'clearpane: document body');
  ctx.effect(() => () => clearReviewStores(), 'clearpane: draft cleanup');
}
