export function resourceChangeBlocked(currentResource, nextResource, commentCount) {
  return currentResource !== nextResource && commentCount > 0;
}

export function shouldHoldDocument({ selection, draftOpen, batchOpen, locked, fileChangeBlocked, sameDocument }) {
  if (fileChangeBlocked) return true;
  return sameDocument && Boolean(selection || draftOpen || batchOpen || locked);
}
