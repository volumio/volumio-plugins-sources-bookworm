'use strict';

// Run once by install.sh after an update of the disabled plugin: asks the
// backend to disable it again, over the socket.io connection every UI uses.
const WebSocket = require('ws');

const socket = new WebSocket('ws://127.0.0.1:3000/socket.io/?EIO=3&transport=websocket');

socket.on('message', (data) => {
  const packet = String(data);
  if (packet === '40') { // connected
    const request = { category: 'music_service', name: 'soloist_connect', action: 'disable' };
    socket.send('42' + JSON.stringify(['pluginManager', request]));
  } else if (packet.startsWith('42["pushDisablePlugin"')) {
    socket.close();
  }
});
