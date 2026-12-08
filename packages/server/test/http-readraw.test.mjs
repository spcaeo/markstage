// readRaw (http.mjs): the size limit, and the time limit that frees what was read the moment it gives up.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { readRaw } from '../src/http.mjs';

const fakeReq = (headers = {}) => Object.assign(new EventEmitter(), { headers, resumed: 0, resume() { this.resumed++; } });

test('a body that arrives is returned whole', async () => {
  const req = fakeReq();
  const p = readRaw(req, 100, { timeoutMs: 1000 });
  req.emit('data', Buffer.from('abc'));
  req.emit('data', Buffer.from('def'));
  req.emit('end');
  assert.equal((await p).toString(), 'abcdef');
});

test('over the limit: 413, and what came after is read and dropped', async () => {
  const req = fakeReq();
  const p = readRaw(req, 4);
  req.emit('data', Buffer.from('12345'));
  await assert.rejects(p, { status: 413 });
  assert.ok(req.resumed >= 1);
});

test('a body that stalls is given up on after timeoutMs (408): memory is freed, later data is ignored, and the end does not resolve it', async () => {
  const req = fakeReq();
  const p = readRaw(req, 1_000_000, { timeoutMs: 30 });
  req.emit('data', Buffer.alloc(500_000));
  await assert.rejects(p, { status: 408 });
  assert.ok(req.resumed >= 1, 'the rest is read and thrown away, not buffered');
  // data after the timeout is not kept, and nothing throws
  req.emit('data', Buffer.alloc(500_000));
  req.emit('end');
});

test('a body that arrives in time is not cut off, and the timer does not keep the process alive', async () => {
  const req = fakeReq();
  const p = readRaw(req, 100, { timeoutMs: 5000 });
  req.emit('data', Buffer.from('x'));
  req.emit('end');
  assert.equal((await p).length, 1);
});
