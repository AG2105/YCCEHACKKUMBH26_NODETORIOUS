# Backend

Minimal Express API using ES Modules and Mongoose. Requires Node.js 22+ and a reachable MongoDB instance.

## Install

```sh
cd backend
npm install
cp .env.example .env
```

Edit `.env`:

```dotenv
PORT=5000
MONGODB_URI=
NODE_ENV=development
```

Set `MONGODB_URI` to your MongoDB connection string (for example, `mongodb://127.0.0.1:27017/backend`). Keep credentials in `.env`; only `.env.example` belongs in version control. Set `NODE_ENV=production` for deployment.

## Start

```sh
npm run dev # development with nodemon
npm start   # Node.js
```

The HTTP server starts only after MongoDB connects. Missing configuration or a failed connection exits with an error. SIGINT and SIGTERM close the HTTP server and database connection, with a 10-second shutdown limit.

## Health check

```sh
curl http://localhost:5000/api/health
```

A healthy response returns HTTP 200:

```json
{"status":"ok","database":"connected","timestamp":"2026-12-18T00:00:00.000Z"}
```

If the database becomes unavailable, the endpoint returns HTTP 503 with `status: "degraded"` and the current database state. Unknown routes return JSON with HTTP 404; errors use centralized JSON handling.

`src/app.js` configures the app without opening a port. `src/server.js` handles environment loading, startup and shutdown. Add future modules under controllers, models, routes, services and utils.

CORS currently allows all origins. Configure an origin allowlist before exposing browser-restricted APIs.
