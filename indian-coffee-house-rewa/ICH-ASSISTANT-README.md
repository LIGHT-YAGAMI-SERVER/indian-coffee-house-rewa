# ICH Café Assistant — upgraded admin-managed version

## What is included
- Customer chat and private admin chat remain in the existing widget.
- Cloudflare Workers AI is used when configured; rules-based replies remain as a fallback.
- Short conversation history is sent with each chat request for follow-up questions.
- Replies support readable paragraphs, headings/labels, bold text and bullet lists.
- Admin-managed knowledge base: add, edit, enable/disable and delete entries from the dashboard.
- Active knowledge is supplied to the AI prompt and is also searchable in rules-only fallback mode.
- Existing reservation/review insights and assistant message logging are preserved.

## Database
The server automatically creates `assistant_knowledge` during `initializeDatabase()`. No manual SQL migration is required. Existing reservation, review and assistant-message tables are not dropped or renamed. `server/schema.sql` includes the reference definition.

## Admin knowledge base
1. Sign in at `/admin.html`.
2. Open **AI Assistant** in the dashboard navigation.
3. In **Assistant knowledge base**, add a category, title and verified information.
4. Save. Active entries are used by the customer assistant automatically.
5. Use Edit, Disable/Enable or Delete to maintain entries.

Add facts that are accurate and safe to publish to website visitors. Do not add passwords, API keys, private customer details or other confidential information.

## Cloudflare Workers AI
Configure these environment variables in Render (never in frontend JavaScript or Git):
- `CLOUDFLARE_ACCOUNT_ID`
- `CLOUDFLARE_API_TOKEN`
- Optional `CLOUDFLARE_MODEL` (defaults to `@cf/google/gemma-4-26b-a4b-it`)

The assistant falls back to built-in rules and matching knowledge if Cloudflare is not configured or a request fails. AI provider allowances and pricing can change; do not assume unlimited usage.

## Accuracy and limits
- The assistant is a website helper, not the restaurant owner or an employee.
- Menu items/prices are only those configured in the website. Unlisted prices must be confirmed with the restaurant.
- Knowledge-base content is admin-provided and should be verified before publishing.
- The assistant does not create, confirm, cancel or modify reservations.
- The reservation form's 7 AM–11 PM validation is not proof of café opening hours.
- Conversation history is limited to recent turns in the current browser chat session; it is not long-term customer memory.
