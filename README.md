# PlikoFlow

Responsive static web app hosted on Cloudflare Pages at https://plikoflow.pages.dev. The frontend is plain HTML/CSS/JavaScript with Supabase JS. Supabase remains the only application backend and system of record; database, authentication, billing, mailbox operations and Lead Finder data remain in the existing Supabase project. Cloudflare Pages Functions provide lightweight website crawling without moving the application backend away from Supabase.

The original Python Scrapy crawler and Overture/KeeLead adapters are preserved in `scrapy-crawler/`. See [Cloudflare crawler deployment](docs/cloudflare-crawler.md) for the current Cloudflare integration and its limitations.

## Accounts and third-party services

Store credentials and recovery codes in a password manager. Share access only using its secure sharing feature. Never put passwords, API keys, recovery codes, or secret values in this repository.

| Account/service | Purpose | Keep access to |
|---|---|---|
| GitHub | Source and deployment source | Account with access to `hygello/Prospectflow` |
| Cloudflare | Static website hosting and lightweight crawler runtime | Account owning `plikoflow.pages.dev` |
| Supabase | Database, Auth, Edge Functions, encrypted mailbox credentials | **Essentials.ai** organization (connected account label: “Essential solutions”); **Pliko Flow Solutions** project |
| Flutterwave | Subscription checkout, transaction verification and webhook | Merchant account |
| Google Cloud | Gmail OAuth client | Project owner account |
| Microsoft Entra ID / Azure | Outlook / Microsoft Graph OAuth client | App-registration owner account |
| Groq (optional) | AI personalization, if enabled | Groq account |
| Google AI Studio (optional) | Gemini personalization, if enabled | Google AI Studio account |
| Serper (optional) | Search fallback, if enabled | Serper account |
| Brave Search (optional) | Search fallback, if enabled | Brave Search account |
| Mailbox providers | User-connected Gmail, Outlook, or other IMAP/SMTP mailboxes | Each mailbox owner's own provider account/app password |

### Domain and sign-in

- The production frontend is served from `https://plikoflow.pages.dev` by Cloudflare Pages. Cloudflare manages the Pages hostname and TLS.
- Pliko Flow account sign-in is email/password through Supabase Auth.
- No Google/Facebook/Apple social sign-in is configured. Google and Microsoft OAuth are for connecting mailboxes, not signing in to Pliko Flow.
- Google Fonts is used for typography. Public web search uses Google's public HTML results and other public-source providers.

## Install and run locally

The main app is static; no frontend build is required.

1. Install Git and a current Node.js LTS release.
2. Clone the repository:
   ```sh
   git clone https://github.com/hygello/Prospectflow.git
   cd Prospectflow
   ```
3. Serve the root over HTTP, for example:
   ```sh
   npx serve public
   ```
4. Open the local URL printed by the server. Do not use `file://`; authentication and API requests need an HTTP origin.
5. The Supabase project URL and publishable key in browser code are public client configuration. Never put a service-role/secret key in frontend code.

### Run the Google public-search relay

Use Node.js 20 or newer. From the repository root:
```sh
cd prospectflow-google-proxy
node server.js
```
The service uses Node's built-in HTTP and fetch APIs. It listens on `PORT`, defaulting to `10000`. Set its required environment variables in the shell or private environment configuration; do not commit a local `.env`.

## Environment variables (names only)

Never put values in this README, source control, screenshots, support messages, or logs.

### Render — `prospectflow-google-search`

- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY`
- `PORT` (provided by Render)

### Supabase Edge Function secrets

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `FLW_SECRET_KEY`
- `FLW_SECRET_HASH`
- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`
- `MICROSOFT_CLIENT_ID`
- `MICROSOFT_CLIENT_SECRET`
- `GROQ_API_KEY` or `GROQ_API_TOKEN`
- `GEMINI_API_KEY` or `GOOGLE_GEMINI_API_KEY`
- `SERPER_API_KEY` (optional)
- `BRAVE_SEARCH_API_KEY` (optional)

The main Render Static Site does not require server environment variables. Its Supabase publishable key is public by design. Service-role, payment, OAuth and provider secrets must remain in Supabase Function Secrets.

## Deploy

### Main website

Render Static Site: `prospectflow-solutions`, repository `hygello/Prospectflow`, branch `main`.

- Build command: `echo 'Static site ready'`
- Publish directory: `public`
- Auto-deploy: enabled on commits to `main`

Push reviewed changes to `main`, then confirm the Render deploy has completed before testing.

### Search relay

Render Web Service: `prospectflow-google-search`, command `node prospectflow-google-proxy/server.js`, same repository and `main` branch. Set the two required environment variables above in Render's Environment page.

### Supabase Edge Functions

Project reference: `skwpjtbqanhfngvoniqh`. Function source is under `supabase/functions/<function-name>/index.ts`.

```sh
supabase login
supabase link --project-ref skwpjtbqanhfngvoniqh
supabase functions deploy <function-name> --project-ref skwpjtbqanhfngvoniqh
```

Set/rotate secrets in Supabase Dashboard → Edge Functions → Function Secrets. Do not put secret values in Git or shared terminal transcripts.

### Flutterwave webhook

Configure the Flutterwave webhook URL as:
```
https://skwpjtbqanhfngvoniqh.supabase.co/functions/v1/flutterwave-billing
```
The webhook verification hash must match the value stored as `FLW_SECRET_HASH` in Supabase Function Secrets. The function verifies each payment with Flutterwave before activating a subscription.

## Database, authentication and email

- Supabase Auth provides email/password account access. Keep email confirmation enabled in Supabase Auth settings. A database trigger currently blocks 22 known disposable-email domains at signup; extend the private blocklist as needed.
- Progressive per-account password lockout is **not implemented**. Both app login forms currently call Supabase Auth directly; do not claim 5-attempt escalating lockout protection until a secure authentication gateway design prevents bypass through the direct Auth endpoint.
- Public-schema database access is protected by RLS. Do not disable RLS or expose the private schema.
- Subscription prices live in `subscription_prices`. The browser sends only a plan ID and currency; the billing function fetches the active price server-side.
- Gmail and Outlook use OAuth. Connected OAuth tokens and custom IMAP/SMTP credentials are encrypted and stored server-side.
- Search and AI provider keys are optional unless their corresponding provider is enabled.

## Backup and restore

### Repository scan

The published repository tree currently contains no `backup.zip`, `site.zip`, `database.sql`, `.env`, SQL dump, or other backup archive. The `.gitignore` excludes environment files, common backup archives/dumps, and private key/certificate files. Never put a backup in the Render publish directory; files there are public.

The connected Supabase organization is currently on the **Free** plan. Supabase documents automatic daily database backups for Pro, Team, and Enterprise projects; Free projects should export their data regularly with the Supabase CLI `db dump` command. No scheduled export, private off-site storage, or encrypted backup copy is currently configured. Set up and test that process before relying on disaster recovery.

### Restore website source

1. In GitHub, identify the last known-good commit in `hygello/Prospectflow`.
2. Revert the faulty commit or restore the required files from that commit; do not force-push over history.
3. Push the reviewed change to `main`.
4. Wait for Render's static site and search relay deployments to complete. Test login, billing return, mailbox sync and lead search.

### Restore Supabase

1. Open **Pliko Flow Solutions** in the Supabase Dashboard.
2. Because the current organization is on the Free plan, do not assume that a scheduled daily backup exists. Locate the latest manual encrypted export in your private backup storage. Supabase recommends regular Free-plan exports with the CLI `db dump` command; see [Supabase database backups](https://supabase.com/docs/guides/platform/backups).
3. Prefer restoring to a separate recovery project first. Validate users, subscriptions, payment records, RLS, Edge Functions and mailbox connection records before switching production.
4. A direct production restore can overwrite newer data. Coordinate a maintenance window and stop writes first. Follow the Supabase CLI restore instructions for the backup format you exported.
5. Re-deploy Edge Functions from this repository and re-enter required secrets in Supabase Function Secrets. Secret values are not stored in this repository.
6. Recheck the Flutterwave webhook, Google/Microsoft OAuth redirect URLs, Render environment variables and Supabase client configuration.

### Encrypted off-site copies

Export database backups only to private storage outside this repository and outside Render's publish directory. Encrypt exports locally (for example, with age or GPG) before uploading to private object storage. Keep the encryption recovery key separately in the password manager and test restores periodically. Never store the key beside the backup.

## Security notes

- Never commit `.env`, service-role keys, Flutterwave secrets, OAuth client secrets, mailbox tokens or private keys.
- The browser publishable key is not a secret; RLS and server-side authorization are the security boundary.
- A browser redirect alone must never mark a subscription paid. Only server-side Flutterwave verification may activate it.
- Supabase Security Advisor currently reports leaked-password protection disabled. Enable it in Supabase Auth password/security settings.
- Database recovery and source-code recovery are separate; both are required for a full application restore.
