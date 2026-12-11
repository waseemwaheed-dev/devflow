import http from 'node:http';
import { config } from './config.js';
import { createApp } from './app.js';
import { initRealtime } from './realtime/socket.js';
import { startDeadlineScheduler } from './services/deadlines.js';
import { prisma } from './lib/prisma.js';
import { checkMailer } from './lib/mailer.js';

const server = http.createServer(createApp());
initRealtime(server);
const scheduler = startDeadlineScheduler();

server.listen(config.PORT, () => {
  console.log(`DevFlow API listening on http://localhost:${config.PORT}`);
  void checkMailer();
});

async function shutdown() {
  clearInterval(scheduler);
  server.close();
  await prisma.$disconnect();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
