import http from 'node:http';
import { config } from './config.js';
import { createApp } from './app.js';
import { initRealtime } from './realtime.js';

const server = http.createServer(createApp());
initRealtime(server);

server.listen(config.port, () => {
  console.log(`API:      http://localhost:${config.port}/api`);
  console.log(`API docs: http://localhost:${config.port}/api/docs`);
});
