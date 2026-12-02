import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rename, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

test('Antigravity installs and updates through a macOS parent alias but rejects a linked plugin',
  { skip: process.platform !== 'darwin' }, async t => {
    const profile = await mkdtemp(join(tmpdir(), 'clearpane-mac-install-'));
    t.after(() => rm(profile, { recursive: true, force: true }));
    const run = promisify(execFile);
    const install = args => run(process.execPath, ['scripts/install-local.mjs', '--home', profile, ...args]);
    await install([]);
    const target = join(profile, '.gemini/config/plugins/antigravity-clearpane');
    await assert.rejects(install([]));
    await install(['--update']);
    assert.equal(JSON.parse(await readFile(join(target, 'plugin.json'))).name, 'antigravity-clearpane');
    assert.equal((await readdir(join(profile, '.gemini/config/clearpane-backups'))).length, 1);
    const moved = join(profile, 'original-plugin');
    await rename(target, moved);
    await symlink(moved, target, 'dir');
    await assert.rejects(install(['--update']), error => /目标目录是链接/.test(error.stderr));
  });
