'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');

test('real Express origin: library, range, HEAD, download and internal asset denial', { timeout: 30000 }, async t => {
  // No real user media, and never write into the user's Entertainment folder.
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'nexora-http-'));
  let child;
  t.after(async () => {
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    }
    await fs.rm(root, { recursive: true, force: true });
  });
  const project = path.resolve(__dirname, '..');
  await fs.copyFile(path.join(project, 'server.js'), path.join(root, 'server.js'));
  await fs.mkdir(path.join(root, 'lib'));
  await fs.copyFile(path.join(project, 'lib/origin-guard.js'), path.join(root, 'lib/origin-guard.js'));
  await fs.mkdir(path.join(root, 'Entertainment'));
  const media = Buffer.from('0123456789');
  await fs.writeFile(path.join(root, 'Entertainment', 'fixture.mp4'), media);
  await fs.mkdir(path.join(root, 'assets', 'previews'), { recursive: true });
  await fs.writeFile(path.join(root, 'assets', 'previews', 'internal.mp4'), media);
  await fs.writeFile(path.join(root, 'assets', 'ordinary.txt'), 'static');
  const probe = net.createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const base = 'http://127.0.0.1:' + port;
  child = spawn(process.execPath, ['server.js'], { cwd: root,
    env: { ...process.env, NODE_PATH: path.join(project, 'node_modules'),
      HOST: '127.0.0.1', PORT: String(port), NEXORA_TRUST_LOOPBACK_PROXY: '0' },
    stdio: ['ignore', 'pipe', 'pipe'] });
  let logs = '';
  child.stdout.on('data', chunk => { logs = (logs + chunk).slice(-8000); });
  child.stderr.on('data', chunk => { logs = (logs + chunk).slice(-8000); });
  let healthy = false;
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) break;
    try { const result = await fetch(base + '/api/health', { signal: AbortSignal.timeout(500) });
      healthy = result.ok; await result.arrayBuffer(); if (healthy) break;
    } catch {}
    await delay(100);
  }
  assert.ok(healthy, logs);
  const catalogue = await (await fetch(base + '/api/library')).json();
  assert.equal(catalogue.total, 1);
  assert.equal(catalogue.files[0].path, 'fixture.mp4');
  const url = base + '/api/stream?path=fixture.mp4';
  const range = await fetch(url, { headers: { Range: 'bytes=2-5' } });
  assert.equal(range.status, 206);
  assert.equal(range.headers.get('content-range'), 'bytes 2-5/10');
  assert.equal(await range.text(), '2345');
  for (const [requestRange, contentRange, body] of [
    ['bytes=-3', 'bytes 7-9/10', '789'],
    ['bytes=8-', 'bytes 8-9/10', '89'],
    ['bytes=8-30', 'bytes 8-9/10', '89'],
  ]) {
    const partial = await fetch(url, { headers: { Range: requestRange } });
    assert.equal(partial.status, 206, requestRange);
    assert.equal(partial.headers.get('content-range'), contentRange, requestRange);
    assert.equal(partial.headers.get('content-length'), String(body.length), requestRange);
    assert.equal(await partial.text(), body, requestRange);
  }
  const partialHead = await fetch(url, { method: 'HEAD', headers: { Range: 'bytes=2-5' } });
  assert.equal(partialHead.status, 206);
  assert.equal(partialHead.headers.get('content-range'), 'bytes 2-5/10');
  assert.equal(partialHead.headers.get('content-length'), '4');
  assert.equal(await partialHead.text(), '');
  const head = await fetch(url, { method: 'HEAD' });
  assert.equal(head.headers.get('content-length'), '10');
  assert.equal(await head.text(), '');
  const invalid = await fetch(url, { headers: { Range: 'bytes=100-200' } });
  assert.equal(invalid.status, 416);
  assert.equal(invalid.headers.get('content-range'), 'bytes */10');
  await invalid.arrayBuffer();
  const download = await fetch(base + '/api/download?path=fixture.mp4');
  assert.match(download.headers.get('content-disposition'), /attachment/);
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), media);
  const outside = await fetch(base + '/api/stream?path=..%2Fserver.js');
  assert.equal(outside.status, 400);
  await outside.arrayBuffer();
  for (const route of ['/assets/previews/internal.mp4', '/assets/%70reviews/internal.mp4']) {
    const result = await fetch(base + route);
    assert.equal(result.status, 404);
    await result.arrayBuffer();
  }
  const staticAsset = await fetch(base + '/assets/ordinary.txt');
  assert.equal(await staticAsset.text(), 'static');
});
