# Indian Coffee House Rewa

Node.js + Express + PostgreSQL sample website.

## Project structure

- `public/` — customer website, admin dashboard, and assistant widget.
- `server/server.js` — Express API, authentication, reservation/review routes, and café assistant.
- `server/schema.sql` — reference copy of the tables initialized by the server.
- `ICH-ASSISTANT-README.md` — assistant setup and behavior notes.

## Local setup

1. Install Node.js 20 or newer.
2. Copy `.env.example` to `.env` (or use `server/.env` when launching with the included VS Code configuration).
3. Fill in `DATABASE_URL` and `JWT_SECRET`.
4. Set `ADMIN_EMAIL` and `ADMIN_PASSWORD_HASH` for admin login.
5. Run `npm install`.
6. Run `npm start`.
7. Open `http://localhost:3000`.

The server creates the required PostgreSQL tables and indexes at startup. Do not run `server/schema.sql` as a migration against an existing database; it is provided as a schema reference.

## Café assistant

The customer assistant is available on the public website. The admin assistant and live dashboard summaries require an authenticated admin session. The built-in rule-based assistant works without an AI API key. Optional AI-provider configuration is server-side only; see `ICH-ASSISTANT-README.md`.

## Render deployment

Connect the GitHub repository to the existing Render web service and use:

- Build command: `npm install`
- Start command: `npm start`

Set secrets in Render Environment Variables, not in GitHub. Keep your existing Aiven database and Render environment variables. Do not upload `.env`, `node_modules`, or credentials.

## Important

This ZIP is a cleaned project package. It has not been tested against your live Render service or Aiven database. Keep a backup and deploy to a test branch first.
