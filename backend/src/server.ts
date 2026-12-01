import http from 'http';
import { Server as SocketIOServer } from 'socket.io';
import { createApp } from './app';
import { connectDatabase } from './config/db';
import { env } from './config/env';
import { initializeSocketIO } from './socket/socketHandler';

async function startServer() {
  await connectDatabase();

  const app = createApp();
  const server = http.createServer(app);

  const io = new SocketIOServer(server, {
    cors: {
      origin: env.CLIENT_URL,
      credentials: true,
    },
    pingTimeout: 20000,
    pingInterval: 10000,
  });

  initializeSocketIO(io);

  server.listen(env.PORT, () => {
    console.log(`[Server] PrivChat backend running on port ${env.PORT}`);
    console.log(`[Server] Accepting client origin: ${env.CLIENT_URL}`);
  });
}

startServer().catch((err) => {
  console.error('[Server] Fatal startup error:', err);
  process.exit(1);
});
