import 'dotenv/config';
import app from './app.js';
import { connectDatabase, disconnectDatabase } from './config/database.js';

const port = Number(process.env.PORT || 5000);
let server;
let shuttingDown = false;

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.info(`${signal} received. Shutting down.`);

  const timeout = setTimeout(() => {
    console.error('Graceful shutdown timed out.');
    process.exit(1);
  }, 10000);
  timeout.unref();

  try {
    if (server) {
      await new Promise((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
        server.closeIdleConnections();
      });
    }
    await disconnectDatabase();
    clearTimeout(timeout);
    process.exitCode = 0;
  } catch {
    console.error('Graceful shutdown failed.');
    process.exit(1);
  }
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

async function start() {
  try {
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error('PORT must be an integer between 1 and 65535.');
    }
    await connectDatabase();
    if (shuttingDown) {
      await disconnectDatabase();
      return;
    }
    server = app.listen(port);
    server.once('listening', () => {
      console.info(`Server listening on port ${port}.`);
    });
    server.on('error', async (error) => {
      console.error(error.code === 'EADDRINUSE'
        ? `Port ${port} is already in use. Stop the existing server or choose another PORT in .env.`
        : 'HTTP server failed to start. Check PORT and availability.');
      await disconnectDatabase();
      process.exitCode = 1;
    });
  } catch (error) {
    // Driver errors can contain connection details; keep credentials out of logs.
    console.error('Startup failed:', error.name === 'Error'
      ? error.message
      : 'Could not connect to MongoDB. Check MONGODB_URI and database availability.');
    await disconnectDatabase();
    process.exitCode = 1;
  }
}

void start();
