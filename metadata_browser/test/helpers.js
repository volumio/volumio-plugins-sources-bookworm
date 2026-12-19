'use strict';

const Module = require('module');
const net = require('net');

// A minimal MPD: replies per command through a handler returning reply lines
// (or an { ack } object). Records every command it receives.
function fakeMpd(handler) {
  const received = [];
  const sockets = new Set();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.setEncoding('utf8');
    socket.write('OK MPD 0.23.12\n');
    let buffer = '';
    socket.on('data', (chunk) => {
      buffer += chunk;
      let i;
      while ((i = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, i);
        buffer = buffer.slice(i + 1);
        received.push(line);
        const reply = handler(line);
        if (reply === 'hang') return;
        if (reply && reply.ack) socket.write(`ACK [50@0] {} ${reply.ack}\n`);
        else socket.write((reply || []).map((l) => l + '\n').join('') + 'OK\n');
      }
    });
    socket.on('error', () => {});
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () =>
      resolve({
        port: server.address().port,
        received,
        close: () => { for (const s of sockets) s.destroy(); server.close(); },
      }));
  });
}

// Enough of kew for the controller: defer, resolve, reject, then, fail.
const kew = {
  defer() {
    let res, rej;
    const promise = new Promise((a, b) => { res = a; rej = b; });
    promise.fail = (fn) => promise.catch(fn);
    return { resolve: res, reject: rej, promise };
  },
  resolve: (v) => Object.assign(Promise.resolve(v), { fail() {} }),
  reject: (e) => Object.assign(Promise.reject(e), { fail() {} }),
};

class FakeVConf {
  loadFile(file) { this.data = JSON.parse(require('fs').readFileSync(file, 'utf8')); }
  get(key) { return this.data[key] && this.data[key].value; }
  set(key, value) { this.data[key] = { value }; }
}

function installFakes() {
  const original = Module._load;
  Module._load = function (request, ...rest) {
    if (request === 'kew') return kew;
    if (request === '/volumio/node_modules/v-conf') return FakeVConf;
    return original.call(this, request, ...rest);
  };
  return () => { Module._load = original; };
}

module.exports = { fakeMpd, installFakes, kew };
