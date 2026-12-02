import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, chmod, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findBrowser } from '../scripts/browser-tool.mjs';

test('browser discovery supports PATH, explicit override and missing executables', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'clearpane-browser-tool-'));
  const previous = { PATH: process.env.PATH, AGENT_BROWSER_BIN: process.env.AGENT_BROWSER_BIN };
  t.after(async () => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    await rm(directory, { recursive: true, force: true });
  });
  const executable = join(directory, process.platform === 'win32' ? 'agent-browser.exe' : 'agent-browser');
  await writeFile(executable, 'fixture'); await chmod(executable, 0o755);
  process.env.AGENT_BROWSER_BIN = executable;
  assert.equal(await findBrowser(), executable);
  delete process.env.AGENT_BROWSER_BIN;
  process.env.PATH = directory;
  // Windows may also have the legacy npm installation; PATH-only lookup is checked on POSIX.
  if (process.platform !== 'win32') assert.equal(await findBrowser(), executable);
  process.env.AGENT_BROWSER_BIN = join(directory, 'missing');
  await assert.rejects(findBrowser(), /未找到 agent-browser/);
});
