import test from 'node:test';
import assert from 'node:assert/strict';
import { readImage } from '../dsh/src/client/read-image.mjs';

function remoteWith(data, calls) {
  return { workspaceFiles: { async readBytes(...args) {
    calls.push(args);
    return { ok: true, value: { data } };
  } } };
}

const options = src => ({ body: JSON.stringify({ src }) });

test('DSH image reader accepts a supported bounded PNG', async () => {
  const calls = [];
  const response = await readImage(remoteWith(new Uint8Array([1, 2]), calls), 'session', '/workspace/doc.md', options('./image.png'));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'image/png');
  assert.equal(calls.length, 1);
});

test('DSH image reader rejects a non-image extension before reading', async () => {
  const calls = [];
  const response = await readImage(remoteWith(new Uint8Array([1]), calls), 'session', '/workspace/doc.md', options('./notes.txt'));
  assert.equal(response.status, 400);
  assert.equal(calls.length, 0);
});

test('DSH image reader rejects content exceeding 20 MiB', async () => {
  const calls = [];
  const response = await readImage(remoteWith(new Uint8Array(20 * 1024 * 1024 + 1), calls), 'session', '/workspace/doc.md', options('./large.png'));
  assert.equal(response.status, 400);
  assert.equal(calls.length, 1);
});
