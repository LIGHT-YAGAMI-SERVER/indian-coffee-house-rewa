# Indian Coffee House Rewa

Node.js + Express + PostgreSQL website.

## Start
- Install Node.js 20 or newer.
- Run `npm install`.
- Set `DATABASE_URL` and `JWT_SECRET` in your environment.
- Configure the existing admin credentials and optional SMTP settings as required by your deployment.
- Run `npm start`.

The server entry point is `server/server.js`; the frontend is served from `public/`.

## Café assistant
See [ICH-ASSISTANT-README.md](ICH-ASSISTANT-README.md). The hybrid assistant has built-in rule-based replies and does not require an AI API key. Optional AI-provider settings are server-side environment variables only.

## Deployment
For Render, connect this repository and use:
- Build command: `npm install`
- Start command: `npm start`

Keep secrets in Render Environment Variables. Never commit `.env` or API keys.
