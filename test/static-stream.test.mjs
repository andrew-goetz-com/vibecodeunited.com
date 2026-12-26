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
