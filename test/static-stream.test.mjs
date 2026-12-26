import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {get} from 'node:http';
import {connect} from 'node:net';
import {Readable} from 'node:stream';
import {makeServer} from '../server.mjs';

async function startServer(t, options = {}) {
  const server = makeServer(options).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return 'http://127.0.0.1:' + server.address().port;
}

test('static read stream errors destroy the stream and response', async t => {
  const stream = new Readable({
    read() {
      this.destroy(new Error('simulated read failure'));
    }
  });
  const streamClosed = new Promise(resolve => stream.once('close', resolve));
  const base = await startServer(t, {
    stat: async () => ({size: 4}),
    createReadStream: () => stream
  });

  await new Promise(resolve => {
    get(base + '/styles.css', res => {
      res.resume();
      res.once('aborted', resolve);
      res.once('error', resolve);
      res.once('close', resolve);
    }).once('error', resolve);
  });
  await streamClosed;
  assert.equal(stream.destroyed, true);
});

test('disconnecting a static response destroys its read stream', async t => {
  const stream = new Readable({read() {}});
  const streamClosed = new Promise(resolve => stream.once('close', resolve));
  let resolveStreamCreated;
  const streamCreated = new Promise(resolve => { resolveStreamCreated = resolve; });
  const base = await startServer(t, {
    stat: async () => ({size: 1024}),
    createReadStream: () => {
      resolveStreamCreated();
      return stream;
    }
  });

  const address = new URL(base);
  const socket = connect(Number(address.port), '127.0.0.1');
  await once(socket, 'connect');
  socket.write('GET /styles.css HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n');
  await streamCreated;
  socket.destroy();

  await streamClosed;
  assert.equal(stream.destroyed, true);
});

test('disconnecting before static stat completes never opens a read stream', {timeout: 5000}, async t => {
  let opened = 0;
  let beginStat, finishStat, finishResponse;
  const statStarted = new Promise(resolve => { beginStat = resolve; });
  const deferredStat = new Promise(resolve => { finishStat = resolve; });
  const responseClosed = new Promise(resolve => { finishResponse = resolve; });
  const server = makeServer({
    stat: () => {
      beginStat();
      return deferredStat;
    },
    createReadStream: () => {
      opened++;
      return Readable.from(Buffer.from('test'));
    }
  }).listen(0, '127.0.0.1');
  server.once('request', (_req, res) => res.once('close', finishResponse));
  t.after(() => {
    finishStat({size: 4});
    server.closeAllConnections();
    server.close();
  });
  await once(server, 'listening');

  const socket = connect(server.address().port, '127.0.0.1');
  t.after(() => socket.destroy());
  await once(socket, 'connect');
  socket.write('GET /styles.css HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n');
  await statStarted;
  socket.destroy();
  await responseClosed;
  finishStat({size: 4});
  // Let the suspended static request resume before checking its side effects.
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(opened, 0);
  const response = await fetch('http://127.0.0.1:' + server.address().port + '/healthz', {
    signal: AbortSignal.timeout(2000)
  });
  assert.equal(response.status, 200);
  assert.equal(await response.text(), 'ok');
});
