# Electricity Chatbot – Backend

A customer-support chatbot API for a retail electricity provider, built with Express, TypeScript and the [Anthropic Claude API](https://docs.anthropic.com/).

- **Existing customers** sign in (last name + ZIP + account number or last 4 of SSN). The bot answers from their account summary (balance, bills, usage, contract) and can email them details.
- **Prospective customers** can look up plans and rates by ZIP code and ask general questions, answered from your own reference content.

Everything company-specific (name, website, content CDN, account API, help topics) is configuration. Nothing is hardcoded.

## Endpoints

| Method | Path | Description |
|---|---|---|
| POST | `/api/auth` | Look up an account and return a signed session token (JWT) |
| POST | `/api/account-summary` | Return the signed-in customer's account summary |
| POST | `/api/chat` | Chat with the assistant; streams the reply as server-sent events (`text`, `tool_start`, `tool_end`, `done`, `error`) |

## Setup

```bash
npm install
cp .env.example .env                                            # fill in your values
cp config/knowledge-sources.example.json config/knowledge-sources.json
npm run dev                                                     # http://localhost:3001
```

Production: `npm run build && npm start`.

## Configuration

See [.env.example](.env.example) for every variable. The main groups:

| Group | Variables |
|---|---|
| Claude | `ANTHROPIC_API_KEY`, `CLAUDE_MODEL` (optional) |
| Branding | `BRAND_NAME`, `BRAND_WEBSITE`, `BRAND_ABOUT`, `SUPPORT_NOTE`, `SUPPORT_EMAIL_FROM_NAME` |
| Reference content | `CONTENT_CDN_BASE`, `KNOWLEDGE_SOURCES_FILE` or `KNOWLEDGE_SOURCES_JSON` |
| Account API | `ACCOUNT_API_*_URL`, `ACCOUNT_API_KEY_HEADER`, `ACCOUNT_API_KEY`, `OAUTH_*` |
| Other | `JWT_SECRET`, `SMTP_*`, `ALLOWED_ORIGINS`, `PORT` |

### Knowledge sources

`config/knowledge-sources.json` maps help topics to content the assistant can fetch, plus the link it should give customers:

```json
{ "topic": "Payment methods, autopay", "cdnPath": "/payment-options.json",
  "linkLabel": "Payment Options", "linkUrl": "/payment-options" }
```

- `cdnPath` is appended to `CONTENT_CDN_BASE`. Use `null` for a topic that has only a link.
- `linkUrl` can be absolute, or relative to `BRAND_WEBSITE`.
- Mark one entry `"fallback": true` (the broadest FAQ) and one `"contact": true`.
- The `fetch_webpage` tool only fetches from the `BRAND_WEBSITE` and `CONTENT_CDN_BASE` hosts.

### Account API

The account API is expected to provide four endpoints: account lookup, account summary, distribution providers by ZIP, and plans by provider. See [src/accountApiClient.ts](src/accountApiClient.ts) for the request and response shapes. Requests authenticate with an OAuth2 client-credentials token plus an optional API-key header. Adapt that file to match your API.

## Project layout

```
src/
  server.ts            Express app, routes, JWT sessions, rate limits
  claude.ts            System prompts and the tool-use streaming loop
  tools.ts             Tool definitions and handlers
  accountApiClient.ts  Account and plans API client
  oauth.ts             OAuth2 client-credentials token cache
  emailClient.ts       SMTP email sending
  config.ts            Branding, knowledge sources and API config
config/
  knowledge-sources.example.json
```
