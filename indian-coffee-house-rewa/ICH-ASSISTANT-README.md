# ICH Café Assistant

This project adds a hybrid café assistant to the customer website and admin dashboard.

## Included
- Floating customer chat on `public/index.html`.
- Floating private admin chat on `public/admin.html`.
- Rule-based answers work without an AI key or paid service.
- Optional OpenAI-compatible chat-completions provider when configured.
- Admin insights from live PostgreSQL reservation/review counts.
- Recent public assistant conversations visible in the admin AI Assistant section.
- Chat logs stored in PostgreSQL in `assistant_messages`.

## Install / deploy
No new npm packages are required. The existing Express, PostgreSQL and Node runtime are used.

1. Replace the matching files in your project with the files from this ZIP.
2. Commit and push to GitHub, then wait for Render to deploy.
3. Open the customer website and use **Ask ICH** at the bottom-right.
4. Sign in to `/admin.html`, then open **AI Assistant** in the sidebar.

The database table is created automatically by `initializeDatabase()` when the server starts. No manual SQL migration is required.

## Optional AI provider
The assistant works in rules-only mode by default. To enable natural-language AI responses, add these Render environment variables:

- `AI_API_KEY` — API key from an AI provider compatible with the OpenAI Chat Completions API.
- `AI_API_URL` — optional; defaults to `https://api.openai.com/v1/chat/completions`.
- `AI_MODEL` — optional; defaults to `gpt-4o-mini`.

Do not commit API keys to GitHub or put them in frontend JavaScript. Keep them only in Render environment variables. Provider usage may cost money; the built-in rules mode does not call an AI provider.

## Important accuracy notes
- The assistant only uses the menu and prices entered in the website source.
- Items with no listed price are described as “Price not listed”.
- The reservation form's 7 AM–11 PM validation is not represented as verified café opening hours.
- The assistant does not create, confirm, cancel or modify reservations.
- Contact/location answers are cautious because a verified full street address and separate contact number are not configured in the assistant.
- Admin assistant endpoints require the existing JWT admin authentication.


## Admin-managed knowledge base

After deployment, sign in to `/admin.html` and open **Knowledge Base** in the left navigation. Add one verified topic per entry (category, title, keywords and answer). Active entries are loaded by the customer assistant and supplied to Cloudflare AI as reference context. If Cloudflare AI is unavailable, a matching title/keyword can still return the saved answer through the rules fallback. Entries can be edited, enabled/disabled or deleted.

The `assistant_knowledge` table and index are created automatically by `initializeDatabase()` on server startup. The admin API is protected by the existing JWT `authenticate` middleware.


## Admin-managed knowledge base

After deployment, sign in at `/admin.html` and choose **Knowledge Base** in the left navigation. Add one verified topic per entry using a category, title, optional comma-separated keywords, and answer text. Active entries are read by the customer assistant and supplied to Cloudflare AI as reference context. When Cloudflare AI is unavailable, matching titles/keywords can still return the saved answer through the rules fallback. Entries can be edited, enabled/disabled, searched, and deleted.

The `assistant_knowledge` table and index are created automatically by `initializeDatabase()` at server startup. All management API routes use the existing JWT `authenticate` middleware. No existing reservations, reviews, or assistant message tables are dropped or altered.
