<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/logo-dark.svg">
    <img src="docs/images/logo.svg" alt="doc-assistant" height="64">
  </picture>
</h1>

**Answers you can check.**

**English** · [Français](README.fr.md)

A self-hosted assistant that answers questions from **your own documents** and cites its sources. Upload Word, Excel, PDF, HTML or Markdown files, or give the address of a web page, review the converted text, approve it: the assistant can then use it.

![A question about library loans, answered in one sentence with the section it comes from](docs/images/assistant.png)

## Why this one?

Most document chatbots index whatever you give them. Here, **nothing is used in an answer until an administrator has approved it**.

- **Reviewed content.** Each file is converted to Markdown and shown next to its original text. Alerts point out amounts and durations that changed during conversion, missing headings and broken tables.
- **Cited answers.** The assistant is told to answer only from approved excerpts and to cite each statement. If it cites a source that does not exist, the answer is replaced with a cautious message.
- **Hybrid search.** Meaning (pgvector) and keywords (PostgreSQL full-text search) are combined, with an optional reranker. Without a reranker, the two passages closest in meaning come first.
- **Categories.** Sort documents by category, for example Java and TypeScript, and let visitors limit their question to one of them.
- **Versions and dates.** A document can have a start and an end date; outside them, it is ignored. A published document stays online while its next version is being reviewed.
- **Quality check.** Administrators keep a list of questions whose answer they know, and check at any time that the assistant still finds the right passages. The report explains each failure and suggests a fix. Visitors' questions are listed with their ratings, and can be filtered by rating and date.
- **Accounts and roles.** Contributors propose documents, administrators approve them. Sign-in by email and password, with Google and Microsoft as options.
- **Adaptable.** Name, scope, instructions, suggested questions and disclaimer are all in one JSON file. The interface comes in English and French, with a light and a dark theme, and works on mobile.

![Reviewing a document: original text on the left, converted document on the right](docs/images/review.png)

*Screenshots use demo data and a simulated AI model.*

## How it works

```mermaid
flowchart LR
  A[Word, Excel, PDF, HTML, Markdown, web page] --> B[Markdown draft + alerts]
  B --> C{Administrator}
  C -- rejects, with a reason --> B
  C -- approves --> D[(PostgreSQL + pgvector)]
  Q[Question] --> S[Hybrid search]
  D --> S
  S --> L[AI model]
  L --> R[Cited answer]
```

Built with Node.js 24, Fastify 5, TypeScript, PostgreSQL, the Vercel AI SDK, Vue 3 and Nuxt UI 4.

## Run it locally

The application is made of two programs. Keep each one open in its own terminal:

```mermaid
flowchart LR
  N[Browser] -- "localhost:5173" --> W["Interface (web/ folder)<br>npm run dev:web"]
  W -- "/api addresses" --> S["Server (src/ folder)<br>npm run dev:server, port 3000"]
  S --> B[(PostgreSQL + pgvector<br>port 5432)]
  S --> I[AI model API]
```

- **The server** searches the documents, calls the AI and manages accounts. It alone reads the `.env` file and knows the API key.
- **The interface** displays the pages and forwards `/api` addresses to the server. It needs no configuration.

So you only open one address in the browser: <http://localhost:5173>.

### Before you start

| You need | To check |
| --- | --- |
| [Node.js](https://nodejs.org) 24 or later | `node --version` |
| PostgreSQL, running, with the [pgvector](https://github.com/pgvector/pgvector#installation) extension 0.5 or later; 0.8 or later recommended, so that search stays fast on a large corpus | step 2 |
| An API key for OpenAI, or for a compatible service | the provider charges for usage |

Unless stated otherwise, run the commands from the project root.

### First installation

**1. Get the project and its dependencies**

```bash
git clone https://github.com/rongeb/doc-assistant.git
cd doc-assistant
npm install
```

A single `npm install` covers both the server and the interface.

**2. Create the database.** Connect to PostgreSQL as a superuser with `psql -U postgres` (on Windows: "SQL Shell (psql)" in the Start menu), then run:

```sql
CREATE ROLE doc_assistant LOGIN PASSWORD 'choose_a_password';
CREATE DATABASE doc_assistant OWNER doc_assistant;
\connect doc_assistant
CREATE EXTENSION vector;
```

The extension is created *inside* the new database, hence the `\connect`. For this local database, a password made of letters and digits saves you from encoding characters such as `@`, `#` or `/` in the connection address.

**3. Configure the server.** Copy the example file:

```bash
cp .env.example .env
```

In `.env`, fill in two lines and leave the others as they are:

```ini
DATABASE_URL=postgres://doc_assistant:choose_a_password@localhost:5432/doc_assistant
OPENAI_API_KEY=your_key
```

`.env` holds your secrets: Git ignores it, do not share it.

**4. Prepare the database**

```bash
npm run db:init
npm run corpus:index
```

`db:init` creates the tables and prints `Database ready`. `corpus:index` sends the sample document to the embedding model and prints `1 indexed, 0 unchanged, 0 error(s)`: this is also the first test of your API key.

If your documents are not in French, read the note on their language in [Configuration](#configuration) first.

**5. Start the server**, in a first terminal

```bash
npm run dev:server
```

It is ready when it prints `Server listening at http://127.0.0.1:3000`. Open <http://localhost:3000/api/health>: `{"status":"ok"}` confirms that the server responds and can reach the database.

**6. Start the interface**, in a second terminal

```bash
npm run dev:web
```

Open <http://localhost:5173> and ask "How long can I keep a book?". The sample document is in French; the assistant answers in the language of the interface. Visitors need no account.

**7. Create the first administrator**, in a third terminal, leaving the other two open

```bash
npm run admin:create -- you@example.com "Your name"
```

Open the link it prints to choose your password (at least 15 characters). You can then manage documents, accounts and quality checks.

### Next time

With PostgreSQL running, all you need is `npm run dev:server` and `npm run dev:web`, in two terminals. `Ctrl+C` stops each of them.

| You have… | You need to… |
| --- | --- |
| changed `src/` | do nothing: the server restarts by itself |
| changed `web/src/` | do nothing: the page updates by itself |
| changed `.env` or `config/assistant.json` | stop and restart `dev:server` |
| pulled a new version of the project | run `npm install`, then `npm run db:init` again (your data is kept) |

### Troubleshooting

| What you see | Cause and solution |
| --- | --- |
| `env must have required property '…'` | The variable is missing: there is no `.env`, or it is not in the project root. |
| `ECONNREFUSED` during `db:init` | PostgreSQL is not running, or its port differs from the one in `DATABASE_URL`. |
| `password authentication failed` | The name or password in `DATABASE_URL` does not match step 2. |
| `extension "vector" is not available` | pgvector is not installed on this PostgreSQL server. |
| `permission denied to create extension "vector"` | Run `CREATE EXTENSION vector;` as a superuser, inside the `doc_assistant` database. |
| `OPENAI_BASE_URL must be a full address` | Leave this line empty for OpenAI; otherwise the address starts with `https://`. |
| `/api/health` returns an error | The server is running but cannot reach the database: check PostgreSQL and `DATABASE_URL`. |
| The page appears, but everything fails | The server is stopped: look at the `dev:server` terminal. |
| Sign-in is refused although the password is right | The browser address must be exactly `PUBLIC_URL`: `localhost`, not `127.0.0.1`, with the same port. |
| `EADDRINUSE` when the server starts | Port 3000 is taken. Set `PORT=3001`, for example, in `.env` and tell the interface: `API_URL=http://127.0.0.1:3001 npm run dev:web` (PowerShell: `$env:API_URL="http://127.0.0.1:3001"; npm run dev:web`). |

## Managing documents

The `/documents` page has three tabs: to review, published, and drafts and history. "Find a document" searches every status by title or file name, and "Best practices guide" explains, with examples, what makes a document easy to use.

- **Archive** takes a document out of the answers; it can be restored. **Delete** is permanent: the document, all its versions and the original files. The history keeps who deleted what.
- **Automatic approval** is off by default. Each administrator can turn it on under "My account": their own uploads are then published as soon as they submit them, provided no alert was raised. Uploads by others always wait for an administrator.

### Categories

Administrators manage the list on the `/categories` page. A document goes to "General" unless another category is chosen when uploading or reviewing it. As soon as published documents cover two categories, a menu appears above the question: "General", the default, searches all documents, whatever their category; any other category limits the search to its own documents.

- Renaming applies at once to all documents, with no new approval and no AI cost. Deleting a category first moves its documents to another one, which is also how to merge duplicates.
- "General" always exists; it is stored as `general`. A document filed under "General" is therefore only found by questions asked in "General". Case does not matter: `java` and `Java` are the same category.
- To change the category of one published document, create a new version, as for any other change.
- A section listed under "Related sections" is added to the answer even if it belongs to another category.
- A category is a search filter, not an access right: every visitor sees every category.

## Checking quality

Approving a document confirms that its text is right. The `/quality` page, for administrators, checks that the assistant still *finds* the right passage among all documents.

| Check | What it covers | Cost | When |
| --- | --- | --- | --- |
| Quick | Is the expected passage given to the AI? | Embedding of the questions, and reranker if configured | After approving, replacing or archiving important documents |
| Full | The same, plus the written answers and off-topic questions | One AI answer per question | Before going live, then after changing the model, instructions or settings |

Checks run in the background, one at a time, on up to 200 reference questions. The last 50 reports are kept.

**Updating from an earlier version?** Run `npm run db:init` again to create the new tables and columns; existing data is kept. Topics typed in earlier versions become categories.

## Configuration

`.env` holds the technical settings; every variable is listed in [`.env.example`](.env.example). The main ones:

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection |
| `OPENAI_API_KEY`, `LLM_MODEL`, `EMBEDDING_MODEL` | AI provider and models |
| `OPENAI_BASE_URL`, `LLM_API=chat` | Use another service with an OpenAI-compatible API |
| `PUBLIC_URL` | Address of the site as browsers see it; `https` is required outside `localhost` |
| `GOOGLE_LOGIN`, `MICROSOFT_LOGIN` | Set to `true` to offer these sign-in options; each needs a client ID and secret |
| `SMTP_URL`, `MAIL_FROM` | Send invitations and password links by email; otherwise, administrators pass the links on themselves |
| `CONVERSION_TIMEOUT_SECONDS` | Longest time allowed to convert or split one document; 30 by default |
| `QUESTION_RETENTION_DAYS` | Visitors' questions and answers are deleted after this many days; 90 by default, `0` to keep them |
| `QUESTION_CLEANUP_EVERY_DAYS`, `QUESTION_CLEANUP_TIME_UTC` | When this deletion runs: every day at `01:00` UTC by default. It also runs each time the server starts, to catch up |
| `RERANK_URL`, `RERANK_MODEL`, `RERANK_API_KEY` | Optional reranker |

For Google or Microsoft, register this callback address with the provider: `<PUBLIC_URL>/api/auth/oidc/google/callback` or `<PUBLIC_URL>/api/auth/oidc/microsoft/callback`.

[`config/assistant.json`](config/assistant.json) holds what the assistant says and how it behaves, for each language.

**If your documents are not in French**, replace `french` with your language in [`src/db/schema.sql`](src/db/schema.sql) and [`src/search/hybrid.ts`](src/search/hybrid.ts) before running `db:init`. This setting drives the keyword search. English stop words ("how", "can"…) are ignored too.

## Security and privacy

- Passwords are hashed with Argon2id; at least 15 characters, and known leaked passwords are refused.
- Sign-in attempts are limited, and an account is locked for 15 minutes after 10 failures in a row.
- Sessions use `HttpOnly`, `SameSite=Strict` cookies, last 12 hours at most, and only a hash of their token is stored.
- Google and Microsoft sign-in uses OpenID Connect with PKCE, and only works for accounts linked through an invitation.
- When importing a web page, the server refuses internal and reserved network addresses, including after a redirect.
- Documents are converted in separate processes with limited time and memory, so a malicious file cannot freeze or stop the server.

Before you go live, keep in mind:

- **Approved documents are public.** Anyone who can reach the site can ask questions, without an account. Search filters are not access rights.
- **Text leaves your server.** Questions, document text and excerpts are sent to the AI provider you configure.
- **Questions are stored** with their answers, and administrators can see them on the quality page. They are deleted after `QUESTION_RETENTION_DAYS` days (90 by default), and visitors are told so below the question field. A question reused as a reference question is a copy and stays until an administrator deletes it.
- **Other traces have no automatic deletion:** the `events` table (user actions and sign-ins, with the IP address of failed ones), server logs and database backups.
- Password sign-in has no second factor.

## Legal responsibility

This software is a tool. **Whoever installs and runs it (company, public body, association or individual) is solely responsible for how it is used and for complying with the laws in force in every country where it is used or offered.** This includes in particular:

- personal data protection, such as the GDPR in the European Union: informing visitors, retention periods, people's rights, the contract with the AI provider and transfers abroad;
- rules on artificial intelligence, including telling people that they are talking to an automated system;
- copyright and confidentiality of the documents you publish;
- accessibility, legal notices and the rules of your sector.

The default settings, including the 90-day retention and the notice shown to visitors, are a starting point and do not guarantee compliance. AI answers can be wrong: check them before relying on them. This note is not legal advice; when in doubt, consult a legal professional. It adds no restriction to the [license](LICENSE).

## Known limits

- Scanned PDFs are refused: there is no OCR.
- Files are limited to 20 MB, and their text to 500,000 characters (about 170 pages): split longer documents, for example by chapter. `.doc` files must first be saved as `.docx`.
- In a Markdown file, images are not read, and only the title of the YAML header is kept.
- Web pages are imported once, not kept in sync. Pages behind a sign-in cannot be imported, and text added by JavaScript is missed.
- Each question is answered on its own; the assistant does not remember the previous one.
- An AI model can still misread a source. Citations are there so that readers can check.

## Development

```bash
npm run typecheck
npm test                          # server; no database or API key needed
npm run test:web                  # Vue components and composables (Vitest)
npx playwright install chromium   # first time only
npm run test:e2e
npm run eval                      # needs the database and API key: calls the real model
```

The automated tests run with an in-memory PostgreSQL, a simulated AI model and a simulated identity provider. `npm run eval` runs the full quality check from the command line, for example in continuous integration, with questions kept in a file: copy `eval/questions.example.jsonl` to `eval/questions.jsonl` and edit it.

| Folder | Content |
| --- | --- |
| `src/` | API, search, document conversion, accounts |
| `web/` | Vue interface; translations in `web/src/locales` |
| `config/` | Assistant behaviour |
| `corpus/` | Documents imported from the command line |
| `scripts/` | Database, administrator, conversion and indexing commands |
| `test/`, `web/test/`, `e2e/` | Server, component and full interface tests |
| `eval/` | Quality measurement |

The code and interface text are in English; code comments and test names are in French.

## Deployment

`npm run build:web` creates `web/dist`. Serve it with your web server, forward `/api` to Fastify (`npm start`), and return `index.html` for other addresses. Set `PUBLIC_URL` to your `https` address and `TRUST_PROXY` to the address of your reverse proxy, so that rate limits apply per visitor. Its read timeout must stay above `CONVERSION_TIMEOUT_SECONDS` (Nginx waits 60 seconds by default), and it must accept 20 MB files (Nginx stops at 1 MB by default: set `client_max_body_size 21m;`). The two conversion processes use 200 to 600 MB of memory in total, and up to 1 GB each on a very large document.

The [French documentation](README.fr.md) goes further: bulk import, document header fields, API routes and adding a language.

## License

Copyright (C) 2026 rongeb

doc-assistant is free software: you can redistribute it and/or modify it under the terms of the [GNU General Public License](LICENSE) as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version. It is distributed without any warranty.

In short: companies may use it for free, and anyone may charge for installation or configuration. If you distribute a modified version, you must provide its source code under the same license.
