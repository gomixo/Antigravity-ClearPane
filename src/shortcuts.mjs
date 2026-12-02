export const isMac = platform => /mac/i.test(platform);

export function isSubmitShortcut(event, mac) {
  return event.key === 'Enter' && !event.altKey && !event.shiftKey && !event.isComposing && !event.repeat &&
    ((event.ctrlKey && !event.metaKey) || (mac && event.metaKey && !event.ctrlKey));
}
