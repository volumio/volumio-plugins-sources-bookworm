'use strict';

const net = require('net');

const MAX_LINES = 1000000;

// MPD takes one command per line, so a newline inside an argument would start
// a second command. Tag values never contain one; replace it to be safe.
function quote(arg) {
  const clean = String(arg).replace(/[\r\n\0]/g, ' ');
  return '"' + clean.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
}

function buildCommand(name, args) {
  return [name].concat((args || []).map(quote)).join(' ');
}

// "Key: value" lines to [key, value] pairs. The value may be empty.
function parsePairs(lines) {
  const pairs = [];
  for (const line of lines) {
    const i = line.indexOf(':');
    if (i < 0) continue;
    pairs.push([line.slice(0, i), line.slice(i + 1).replace(/^ /, '')]);
  }
  return pairs;
}

// Song blocks, each starting at a "file" line.
function parseSongs(lines) {
  const songs = [];
  let song = null;
  for (const [key, value] of parsePairs(lines)) {
    if (key === 'file') {
      song = { file: value };
      songs.push(song);
    } else if (song) {
      const k = key.toLowerCase();
      if (!(k in song)) song[k] = value;
    }
  }
  return songs;
}

class MpdClient {
  constructor({ host = '127.0.0.1', port = 6600, timeoutMs = 4000 } = {}) {
    this.host = host;
    this.port = port;
    this.timeoutMs = timeoutMs;
    this.sockets = new Set();
    this.closed = false;
  }

  // One connection per command: cheap on localhost, and nothing stays open
  // between calls for onStop to release.
  run(name, args) {
    if (this.closed) return Promise.reject(new Error('mpd: client closed'));
    const command = buildCommand(name, args);
    return new Promise((resolve, reject) => {
      const socket = net.createConnection({ host: this.host, port: this.port });
      this.sockets.add(socket);
      socket.setEncoding('utf8');
      socket.setTimeout(this.timeoutMs);

      let buffer = '';
      let greeted = false;
      let settled = false;
      const lines = [];

      const finish = (error, value) => {
        if (settled) return;
        settled = true;
        this.sockets.delete(socket);
        socket.destroy();
        if (error) reject(error);
        else resolve(value);
      };

      socket.on('timeout', () => finish(new Error('mpd: timeout')));
      socket.on('error', (error) => finish(error));
      socket.on('close', () => finish(new Error('mpd: connection closed')));
      socket.on('data', (chunk) => {
        buffer += chunk;
        let i;
        while ((i = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, i);
          buffer = buffer.slice(i + 1);
          if (!greeted) {
            if (!line.startsWith('OK MPD')) return finish(new Error('mpd: bad greeting'));
            greeted = true;
            socket.write(command + '\n');
          } else if (line === 'OK') {
            return finish(null, lines);
          } else if (line.startsWith('ACK')) {
            return finish(new Error(line));
          } else {
            lines.push(line);
            if (lines.length > MAX_LINES) return finish(new Error('mpd: reply too large'));
          }
        }
      });
    });
  }

  close() {
    this.closed = true;
    for (const socket of this.sockets) socket.destroy();
    this.sockets.clear();
  }
}

module.exports = { MpdClient, buildCommand, quote, parsePairs, parseSongs };
