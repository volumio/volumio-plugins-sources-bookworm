'use strict';

const net = require('net');
const EventEmitter = require('events');

const SOCKET_PATH = '/var/run/dbus/system_bus_socket';
const MSG_METHOD_CALL = 1;
const MSG_METHOD_RETURN = 2;
const MSG_ERROR = 3;
const MSG_SIGNAL = 4;

class DbusWriter {
  constructor(baseOffset = 0) {
    this.chunks = [];
    this.length = 0;
    this.baseOffset = baseOffset;
  }

  align(boundary) {
    const pad = (boundary - ((this.baseOffset + this.length) % boundary)) % boundary;
    if (pad > 0) {
      this.chunks.push(Buffer.alloc(pad));
      this.length += pad;
    }
  }

  writeByte(val) {
    this.chunks.push(Buffer.from([val & 0xff]));
    this.length += 1;
  }

  writeUint32(val) {
    this.align(4);
    const b = Buffer.alloc(4);
    b.writeUInt32LE(val >>> 0, 0);
    this.chunks.push(b);
    this.length += 4;
  }

  writeString(str) {
    const strBuf = Buffer.from(str, 'utf8');
    this.writeUint32(strBuf.length);
    this.chunks.push(strBuf, Buffer.from([0]));
    this.length += strBuf.length + 1;
  }


  writeInt64(val) {
    this.align(8);
    const b = Buffer.alloc(8);
    b.writeBigInt64LE(BigInt(Math.round(Number(val) || 0)), 0);
    this.chunks.push(b);
    this.length += 8;
  }

  writeBoolean(val) {
    this.writeUint32(val ? 1 : 0);
  }

  writeStringArray(arr) {
    const inner = new DbusWriter();
    for (const item of arr) inner.writeString(String(item));
    const innerBuf = inner.toBuffer();
    this.writeUint32(innerBuf.length);
    this.chunks.push(innerBuf);
    this.length += innerBuf.length;
  }

  writeSignature(sig) {
    const sigBuf = Buffer.from(sig, 'utf8');
    this.writeByte(sigBuf.length);
    this.chunks.push(sigBuf, Buffer.from([0]));
    this.length += sigBuf.length + 1;
  }

  writeVariant(sig, value) {
    this.writeSignature(sig);
    if (sig === 's' || sig === 'o') this.writeString(String(value));
    else if (sig === 'u') this.writeUint32(Number(value) >>> 0);
    else if (sig === 'x') this.writeInt64(value);
    else if (sig === 'b') this.writeBoolean(value);
    else if (sig === 'as') this.writeStringArray(value);
    else if (sig === 'g') this.writeSignature(String(value));
    else if (sig === 'a{sv}') this.writeDictStringVariant(value);
  }

  writeDictStringVariant(obj) {
    const cur = this.baseOffset + this.length; const afterLen = cur + ((4 - (cur % 4)) % 4) + 4; const inner = new DbusWriter(afterLen + ((8 - (afterLen % 8)) % 8));
    for (const [k, v] of Object.entries(obj)) {
      inner.align(8);
      inner.writeString(k);
      inner.writeVariant(v.sig, v.val);
    }
    const innerBuf = inner.toBuffer();
    this.writeUint32(innerBuf.length);
    this.align(8);
    this.chunks.push(innerBuf);
    this.length += innerBuf.length;
  }


  writeManagedObjects(objPath, ifaceName, propsDict) {
    const outer = new DbusWriter(this.baseOffset + this.length + 4 + ((8 - ((this.baseOffset + this.length + 4) % 8)) % 8));
    outer.align(8);
    outer.writeString(objPath);
    const cur1 = outer.baseOffset + outer.length;
    const afterLen1 = cur1 + ((4 - (cur1 % 4)) % 4) + 4;
    const ifaces = new DbusWriter(afterLen1 + ((8 - (afterLen1 % 8)) % 8));
    ifaces.align(8);
    ifaces.writeString(ifaceName);
    ifaces.writeDictStringVariant(propsDict);
    const ifacesBuf = ifaces.toBuffer();
    outer.writeUint32(ifacesBuf.length);
    outer.align(8);
    outer.chunks.push(ifacesBuf);
    outer.length += ifacesBuf.length;
    const outerBuf = outer.toBuffer();
    this.writeUint32(outerBuf.length);
    this.align(8);
    this.chunks.push(outerBuf);
    this.length += outerBuf.length;
  }

  toBuffer() {
    return Buffer.concat(this.chunks, this.length);
  }
}

class DbusReader {
  constructor(buf, offset = 0) {
    this.buf = buf;
    this.offset = offset;
  }

  align(boundary) {
    this.offset += (boundary - (this.offset % boundary)) % boundary;
  }

  readByte() {
    return this.buf.readUInt8(this.offset++);
  }

  readUint32() {
    this.align(4);
    const v = this.buf.readUInt32LE(this.offset);
    this.offset += 4;
    return v;
  }

  readString() {
    const len = this.readUint32();
    const str = this.buf.toString('utf8', this.offset, this.offset + len);
    this.offset += len + 1;
    return str;
  }

  readVariant() {
    const len = this.readByte();
    const sig = this.buf.toString('utf8', this.offset, this.offset + len);
    this.offset += len + 1;
    if (sig === 's' || sig === 'o') return this.readString();
    if (sig === 'u') return this.readUint32();
    return null;
  }
}

function buildMessage({ type, serial, headers, bodyWriter, bodySig }) {
  const hdr = new DbusWriter();
  const add = (code, sig, val) => {
    hdr.align(8);
    hdr.writeByte(code);
    hdr.writeVariant(sig, val);
  };
  if (headers.path) add(1, 'o', headers.path);
  if (headers.interface) add(2, 's', headers.interface);
  if (headers.member) add(3, 's', headers.member);
  if (headers.errorName) add(4, 's', headers.errorName);
  if (headers.replySerial !== undefined) add(5, 'u', headers.replySerial);
  if (headers.destination) add(6, 's', headers.destination);
  if (bodySig) add(8, 'g', bodySig);

  const hdrBuf = hdr.toBuffer();
  const bodyBuf = bodyWriter ? bodyWriter.toBuffer() : Buffer.alloc(0);
  const msg = new DbusWriter();
  msg.writeByte(0x6c);
  msg.writeByte(type);
  msg.writeByte(0);
  msg.writeByte(1);
  msg.writeUint32(bodyBuf.length);
  msg.writeUint32(serial);
  msg.writeUint32(hdrBuf.length);
  msg.chunks.push(hdrBuf);
  msg.length += hdrBuf.length;
  msg.align(8);
  msg.chunks.push(bodyBuf);
  msg.length += bodyBuf.length;
  return msg.toBuffer();
}

class SystemDbusClient extends EventEmitter {
  constructor(socketPath = SOCKET_PATH) {
    super();
    this.socketPath = socketPath;
    this.socket = null;
    this.serial = 1;
    this.pending = new Map();
    this.recvBuf = Buffer.alloc(0);
    this.handlers = new Map();
  }

  connect() {
    return new Promise((resolve, reject) => {
      const sock = net.createConnection(this.socketPath);
      this.socket = sock;
      sock.once('error', reject);
      sock.once('connect', () => {
        const uid = process.getuid ? process.getuid() : 1000;
        const uidHex = Buffer.from(String(uid), 'utf8').toString('hex');
        sock.write('\0AUTH EXTERNAL ' + uidHex + '\r\n');
      });
      const onAuth = (chunk) => {
        this.recvBuf = Buffer.concat([this.recvBuf, chunk]);
        const idx = this.recvBuf.indexOf('\r\n');
        if (idx === -1) return;
        const line = this.recvBuf.slice(0, idx).toString('utf8');
        this.recvBuf = this.recvBuf.slice(idx + 2);
        if (!line.startsWith('OK ')) {
          sock.destroy();
          return reject(new Error('D-Bus auth failed: ' + line));
        }
        sock.off('data', onAuth);
        sock.off('error', reject);
        sock.on('data', (d) => this._onData(d));
        sock.on('error', (err) => this.emit('error', err));
        sock.write('BEGIN\r\n');
        if (this.recvBuf.length > 0) {
          const rem = this.recvBuf;
          this.recvBuf = Buffer.alloc(0);
          this._onData(rem);
        }
        this.call({
          destination: 'org.freedesktop.DBus',
          path: '/org/freedesktop/DBus',
          interface: 'org.freedesktop.DBus',
          member: 'Hello'
        }).then(() => resolve()).catch(reject);
      };
      sock.on('data', onAuth);
    });
  }

  registerObject(p, fn) { this.handlers.set(p, fn); }
  unregisterObject(p) { this.handlers.delete(p); }

  call({ destination, path, interface: iface, member, bodyWriter, bodySig }) {
    const serial = this.serial++;
    const pkt = buildMessage({ type: MSG_METHOD_CALL, serial, headers: { destination, path, interface: iface, member }, bodyWriter, bodySig });
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(serial); reject(new Error("D-Bus timeout on " + member)); }, 5000); this.pending.set(serial, { resolve: (v) => { clearTimeout(timer); resolve(v); }, reject: (e) => { clearTimeout(timer); reject(e); } });
      this.socket.write(pkt);
    });
  }

  sendSignal({ path, interface: iface, member, bodyWriter, bodySig }) {
    if (!this.socket || this.socket.destroyed) return;
    this.socket.write(buildMessage({ type: MSG_SIGNAL, serial: this.serial++, headers: { path, interface: iface, member }, bodyWriter, bodySig }));
  }

  _onData(chunk) {
    this.recvBuf = Buffer.concat([this.recvBuf, chunk]);
    while (this.recvBuf.length >= 16) {
      const bodyLen = this.recvBuf.readUInt32LE(4);
      const hdrLen = this.recvBuf.readUInt32LE(12);
      const hdrEnd = 16 + hdrLen;
      const bodyOff = hdrEnd + ((8 - (hdrEnd % 8)) % 8);
      if (this.recvBuf.length < bodyOff + bodyLen) break;
      const msg = this.recvBuf.slice(0, bodyOff + bodyLen);
      this.recvBuf = this.recvBuf.slice(bodyOff + bodyLen);
      this._handleMessage(msg, hdrEnd, bodyOff);
    }
  }

  _handleMessage(msg, hdrEnd, bodyOff) {
    const type = msg.readUInt8(1);
    const serial = msg.readUInt32LE(8);
    const reader = new DbusReader(msg, 16);
    const h = {};
    while (reader.offset < hdrEnd) {
      reader.align(8);
      if (reader.offset >= hdrEnd) break;
      const c = reader.readByte();
      const v = reader.readVariant();
      if (c === 1) h.path = v;
      else if (c === 2) h.interface = v;
      else if (c === 3) h.member = v;
      else if (c === 4) h.errorName = v;
      else if (c === 5) h.replySerial = v;
      else if (c === 7) h.sender = v;
    }
    const body = new DbusReader(msg, bodyOff);
    if (type === MSG_METHOD_RETURN || type === MSG_ERROR) {
      const req = this.pending.get(h.replySerial);
      if (!req) return;
      this.pending.delete(h.replySerial);
      if (type === MSG_ERROR) {
        let m = h.errorName || 'D-Bus error';
        try { if (bodyOff < msg.length) m = body.readString(); } catch (e) {}
        req.reject(new Error(m));
      } else req.resolve(body);
      return;
    }
    if (type === MSG_METHOD_CALL && this.socket && !this.socket.destroyed) {
      const fn = this.handlers.get(h.path);
      const reply = (bw, bs) => this.socket.write(buildMessage({ type: MSG_METHOD_RETURN, serial: this.serial++, headers: { destination: h.sender, replySerial: serial }, bodyWriter: bw, bodySig: bs }));
      const replyErr = (en, em) => {
        const bw = new DbusWriter();
        bw.writeString(em || en);
        this.socket.write(buildMessage({ type: MSG_ERROR, serial: this.serial++, headers: { destination: h.sender, replySerial: serial, errorName: en }, bodyWriter: bw, bodySig: 's' }));
      };
      if (!fn) return replyErr('org.freedesktop.DBus.Error.UnknownObject', 'Unknown object');
      fn(h, body, reply, replyErr);
    }
  }

  disconnect() {
    for (const [, r] of this.pending) r.reject(new Error('D-Bus disconnected'));
    this.pending.clear();
    if (this.socket) { this.socket.destroy(); this.socket = null; }
  }
}

module.exports = { SystemDbusClient, DbusWriter };
