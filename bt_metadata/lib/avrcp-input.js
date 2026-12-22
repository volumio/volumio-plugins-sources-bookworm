'use strict';

const fs = require('fs');

const KEY_MAP = {
  119: 'PlayPause',
  128: 'Stop',
  163: 'Next',
  164: 'PlayPause',
  165: 'Previous',
  166: 'Stop',
  200: 'PlayPause',
  201: 'PlayPause',
  207: 'PlayPause'
};

function parseAvrcpEventNodes(procDevicesText) {
  const nodes = [];
  const blocks = String(procDevicesText || '').split(/\n\s*\n/);
  for (const block of blocks) {
    if (!/N:\s*Name=".*\(AVRCP\)"/i.test(block)) continue;
    const match = block.match(/H:\s*Handlers=.*\b(event\d+)\b/);
    if (match) nodes.push('/dev/input/' + match[1]);
  }
  return nodes;
}

class AvrcpInputWatcher {
  constructor({ onCommand, logger, procPath = '/proc/bus/input/devices', inputDir = '/dev/input' }) {
    this.onCommand = onCommand;
    this.logger = logger;
    this.procPath = procPath;
    this.inputDir = inputDir;
    this.streams = new Map();
    this.dirWatcher = null;
    this.pollTimer = null;
  }

  start() {
    this.scan();
    this.pollTimer = setInterval(() => this.scan(), 2000);
    try {
      this.dirWatcher = fs.watch(this.inputDir, () => setTimeout(() => this.scan(), 600));
      this.dirWatcher.on('error', () => {});
    } catch (e) {}
  }

  scan() {
    let text = '';
    try {
      text = fs.readFileSync(this.procPath, 'utf8');
    } catch (e) {
      return;
    }
    const activeNodes = new Set(parseAvrcpEventNodes(text));
    for (const [devPath, stream] of this.streams.entries()) {
      if (!activeNodes.has(devPath)) {
        try { stream.destroy(); } catch (e) {}
        this.streams.delete(devPath);
      }
    }
    for (const devPath of activeNodes) {
      if (!this.streams.has(devPath)) this.attachDevice(devPath);
    }
  }

  attachDevice(devPath) {
    try {
      const stream = fs.createReadStream(devPath);
      let buf = Buffer.alloc(0);
      this.streams.set(devPath, stream);

      stream.on('open', () => {
        if (this.logger) this.logger.info('[bt_metadata] Listening to AVRCP input: ' + devPath);
      });

      stream.on('data', (chunk) => {
        buf = Buffer.concat([buf, chunk]);
        while (buf.length >= 24) {
          const evType = buf.readUInt16LE(16);
          const evCode = buf.readUInt16LE(18);
          const evValue = buf.readInt32LE(20);
          buf = buf.slice(24);
          if (evType === 1 && evValue === 1) {
            if (KEY_MAP[evCode]) {
              this.onCommand(KEY_MAP[evCode]);
            } else if (this.logger) {
              this.logger.info('[bt_metadata] Unmapped AVRCP key code: ' + evCode);
            }
          }
        }
      });

      const cleanup = () => { this.streams.delete(devPath); };
      stream.on('error', cleanup);
      stream.on('close', cleanup);
    } catch (e) {}
  }

  stop() {
    if (this.pollTimer) { clearInterval(this.pollTimer); this.pollTimer = null; }
    if (this.dirWatcher) { try { this.dirWatcher.close(); } catch (e) {} this.dirWatcher = null; }
    for (const stream of this.streams.values()) {
      try { stream.destroy(); } catch (e) {}
    }
    this.streams.clear();
  }
}

module.exports = { AvrcpInputWatcher, parseAvrcpEventNodes, KEY_MAP };
