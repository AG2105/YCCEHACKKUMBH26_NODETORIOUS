import 'dotenv/config';
import app from './app.js';
import { validateEnv } from './config/env.js';
import { logger } from './config/logger.js';
import { connectDatabase, disconnectDatabase } from './config/database.js';

let port;
let server;
let shuttingDown = false;

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info(`${signal} received. Shutting down.`);

  const timeout = setTimeout(() => {
    logger.error('Graceful shutdown timed out.');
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
    logger.error('Graceful shutdown failed.');
    process.exit(1);
  }
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

async function start() {
  try {
    const env = validateEnv(process.env);
    if(!process.env.JWT_SECRET || process.env.JWT_SECRET.length<32)throw new Error('JWT_SECRET must contain at least 32 characters.');
    const tokenLifetime=Number(process.env.JWT_EXPIRES_IN_SECONDS??604800);
    if(!Number.isSafeInteger(tokenLifetime)||tokenLifetime<1)throw new Error('Invalid JWT_EXPIRES_IN_SECONDS configuration.');
    port = env.PORT;
    await connectDatabase();
    if (shuttingDown) {
      await disconnectDatabase();
      return;
    }
    server = app.listen(port);
    server.once('listening', () => {
      logger.info(`Server listening on port ${port}.`);
    });
    server.on('error', async (error) => {
      logger.error(error.code === 'EADDRINUSE'
        ? `Port ${port} is already in use. Stop the existing server or choose another PORT in .env.`
        : 'HTTP server failed to start. Check PORT and availability.');
      await disconnectDatabase();
      process.exitCode = 1;
    });
  } catch (error) {
    // Driver errors can contain connection details; keep credentials out of logs.
    logger.error({ code: 'STARTUP_FAILED' }, error.name === 'Error'
      ? error.message
      : 'Could not connect to MongoDB. Check configuration and database availability.');
    await disconnectDatabase();
    process.exitCode = 1;
  }
}

void start();
