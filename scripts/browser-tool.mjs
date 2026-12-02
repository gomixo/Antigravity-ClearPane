import { access } from 'node:fs/promises';
import { constants } from 'node:fs';
import { delimiter, join } from 'node:path';
import { homedir } from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
export async function findBrowser() {
  const candidates = process.env.AGENT_BROWSER_BIN ? [process.env.AGENT_BROWSER_BIN] : [
    ...(process.platform === 'win32' ? [join(homedir(), 'AppData/Roaming/npm/node_modules/agent-browser/bin/agent-browser-win32-x64.exe')] : []),
    ...(process.env.PATH ?? '').split(delimiter).filter(Boolean).map(directory => join(directory,
      process.platform === 'win32' ? 'agent-browser.exe' : 'agent-browser')),
  ];
  for (const candidate of candidates) {
    try { await access(candidate, constants.X_OK); return candidate; } catch { /* Try the next PATH entry. */ }
  }
  throw new Error('未找到 agent-browser；请安装工具或设置 AGENT_BROWSER_BIN 为可执行文件路径。');
}

export function browserCommand(executable, session, extraArgs = []) {
  const cdp = process.env.AGENT_BROWSER_CDP;
  let started = false;
  return async (...args) => {
    const base = ['--session', session, ...(cdp ? ['--cdp', cdp, '--pin-tab'] : []), ...extraArgs];
    const invoke = args => run(executable, [...base, ...args],
      { windowsHide: true, timeout: 30000, maxBuffer: 1024 * 1024 });
    if (cdp && !started) {
      if (args[0] === 'close') return '';
      await invoke(['tab', 'new', 'about:blank']);
      started = true;
    }
    // A CDP browser belongs to the user; only close the test's own tab.
    return (await invoke(cdp && args[0] === 'close' ? ['tab', 'close'] : args)).stdout;
  };
}
