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
| Groq | Lead Finder query planning and inbox classification | Groq account |
| Google AI Studio | Personalized outreach and reply suggestions only | Google AI Studio account |
| Tavily and Exa | Public business discovery search | Provider accounts / configured free quotas |
| OpenStreetMap, Overture Maps and Wikidata | Public business/location discovery | Public data sources |
| GitHub | Public organization discovery for relevant technology searches | GitHub account / public API access |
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

### Lead Finder discovery architecture

Lead Finder searches for genuine businesses only. It excludes business directories, review/listing pages, editorial articles, job boards and personal social profiles without an official business website. Search sources include Tavily, Exa, OpenStreetMap, Overture Maps, Wikidata and relevant public GitHub organization profiles. Groq plans queries; Gemini is not used by Lead Finder.

Only the owner-operated account's own searches populate the owner-operated private business catalogue; other customers' search results are never copied into it. Verified business identities with an official website are deduplicated by domain. The catalogue stores company-level identity and provenance only; it deliberately excludes contact names, email addresses, phone numbers, mailbox content and user notes.

### AI writing and saved drafts

Personalized outreach emails and reply suggestions use the Gemini 2.5 Flash API endpoint only. Lead Finder does not use Gemini; Groq handles query planning and inbox classification.

- Per-user Gemini allowance: 8 requests in a rolling 24-hour window.
- Per-user burst protection: 5 requests in 10 minutes.
- There is no shared project-wide daily Gemini cap.
- Google controls model lifecycle and serving. A request addressed to the retired Gemini 2.5 Flash model name may be routed by Google to a newer compatible model; PlikoFlow records returned model-version telemetry rather than claiming it can override Google's routing.

Single-prospect email drafts are stored in the user-owned, subscription-guarded prospect_email_drafts table and autosaved while edited. Campaign-specific personalized messages remain stored with their campaign recipients.

## Environment variables (names only)

Never put values in this README, source control, screenshots, support messages, or logs.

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
- `TAVILY_API_KEY`
- `EXA_API_KEY`
- `GITHUB_ACTIONS_TOKEN` (optional; public GitHub API fallback is available)
- `EMAIL_VAULT_KEY`
- `UNSUBSCRIBE_SECRET`

The Cloudflare Pages frontend does not require server environment variables. Its Supabase publishable key is public by design. Service-role, payment, OAuth and provider secrets must remain in Supabase Function Secrets.

## Deploy

### Main website

Cloudflare Pages production site: https://plikoflow.pages.dev, repository hygello/Prospectflow, production branch main.

- Root directory: repository root (leave blank)
- Build command: blank (or exit 0 if the dashboard requires one)
- Build output directory: public
- Keep the functions/ directory at the repository root; Cloudflare Pages uses it for /api/crawl.
- Use a Git-connected Pages deployment. Direct Upload does not deploy Pages Functions.

Push reviewed changes to main, then verify the Cloudflare Pages deployment is successful before testing production. Render is not the production host for PlikoFlow.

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

The published repository tree currently contains no `backup.zip`, `site.zip`, `database.sql`, `.env`, SQL dump, or other backup archive. The `.gitignore` excludes environment files, common backup archives/dumps, and private key/certificate files. Never put a backup in the Cloudflare Pages public build directory or any public website asset folder.

The connected Supabase organization is currently on the **Free** plan. Supabase documents automatic daily database backups for Pro, Team, and Enterprise projects; Free projects should export their data regularly with the Supabase CLI `db dump` command. No scheduled export, private off-site storage, or encrypted backup copy is currently configured. Set up and test that process before relying on disaster recovery.

### Restore website source

1. In GitHub, identify the last known-good commit in `hygello/Prospectflow`.
2. Revert the faulty commit or restore the required files from that commit; do not force-push over history.
3. Push the reviewed change to `main`.
4. Confirm the Cloudflare Pages deployment for plikoflow.pages.dev has completed. Test login, billing return, mailbox sync and Lead Finder, including the /api/crawl Pages Function.

### Restore Supabase

1. Open **Pliko Flow Solutions** in the Supabase Dashboard.
2. Because the current organization is on the Free plan, do not assume that a scheduled daily backup exists. Locate the latest manual encrypted export in your private backup storage. Supabase recommends regular Free-plan exports with the CLI `db dump` command; see [Supabase database backups](https://supabase.com/docs/guides/platform/backups).
3. Prefer restoring to a separate recovery project first. Validate users, subscriptions, payment records, RLS, Edge Functions and mailbox connection records before switching production.
4. A direct production restore can overwrite newer data. Coordinate a maintenance window and stop writes first. Follow the Supabase CLI restore instructions for the backup format you exported.
5. Re-deploy Edge Functions from this repository and re-enter required secrets in Supabase Function Secrets. Secret values are not stored in this repository.
6. Recheck the Flutterwave webhook, Google/Microsoft OAuth redirect URLs, Supabase Function Secrets and Supabase client configuration.

### Encrypted off-site copies

Export database backups only to private storage outside this repository and outside the public website build directory. Encrypt exports locally (for example, with age or GPG) before uploading to private object storage. Keep the encryption recovery key separately in the password manager and test restores periodically. Never store the key beside the backup.

## Security notes

- Never commit `.env`, service-role keys, Flutterwave secrets, OAuth client secrets, mailbox tokens or private keys.
- The browser publishable key is not a secret; RLS and server-side authorization are the security boundary.
- A browser redirect alone must never mark a subscription paid. Only server-side Flutterwave verification may activate it.
- Supabase Security Advisor currently reports leaked-password protection disabled. Enable it in Supabase Auth password/security settings.
- Database recovery and source-code recovery are separate; both are required for a full application restore.
