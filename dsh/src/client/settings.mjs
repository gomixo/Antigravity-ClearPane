export const DEFAULT_SETTINGS = Object.freeze({ fontSize: 16, lineHeight: 1.8, colorMode: 'system' });

const KEY = 'clearpane-dsh:settings:v1';
const COLOR_MODES = ['system', 'light', 'dark'];

export function normalizeSettings(data) {
  if (!data || typeof data !== 'object') return { ...DEFAULT_SETTINGS };
  const fontSize = Number.isInteger(data.fontSize) && data.fontSize >= 14 && data.fontSize <= 22
    ? data.fontSize : DEFAULT_SETTINGS.fontSize;
  const lineHeight = typeof data.lineHeight === 'number' && Number.isFinite(data.lineHeight)
    && data.lineHeight >= 1.4 && data.lineHeight <= 2.2
    ? Math.round(data.lineHeight * 10) / 10 : DEFAULT_SETTINGS.lineHeight;
  const colorMode = COLOR_MODES.includes(data.colorMode) ? data.colorMode : DEFAULT_SETTINGS.colorMode;
  return { fontSize, lineHeight, colorMode };
}

export function loadSettings(storage = globalThis.localStorage) {
  if (!storage) return { ...DEFAULT_SETTINGS };
  try {
    const raw = storage.getItem(KEY);
    if (raw === null || raw.length > 4096) return { ...DEFAULT_SETTINGS };
    return normalizeSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings, storage = globalThis.localStorage) {
  if (!storage) return false;
  try {
    storage.setItem(KEY, JSON.stringify(normalizeSettings(settings)));
    return true;
  } catch {
    return false;
  }
}
