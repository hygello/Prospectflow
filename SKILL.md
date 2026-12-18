---
description: Product, engineering, security, deployment, and billing
  guide for PlikoFlow, a lead-generation and sales workflow SaaS. Use
  when building, modifying, debugging, reviewing, deploying, or
  integrating PlikoFlow.
name: plikoflow
---

# PlikoFlow --- Agent Skill

## 1. Purpose and operating rules

PlikoFlow is a SaaS application for discovering prospects, managing
leads, communicating with prospects, and running sales outreach. This
skill is the source of product intent and implementation constraints for
AI coding agents working on the project.

### Non-negotiable rules

1.  **Preserve the existing production data.** Supabase is the sole
    application backend. Do not replace the Supabase project, reset the
    database, drop tables, truncate data, or create a parallel backend.
2.  **Protect secrets and encryption.** Never expose Supabase
    service-role credentials, Flutterwave secret keys, OAuth secrets,
    JWT signing secrets, email-vault/encryption keys, or other secrets
    in browser code, logs, commits, screenshots, or responses. Never
    rotate or replace an existing encryption key without an explicit
    migration plan and user approval.
3.  **Do not introduce paid infrastructure.** The infrastructure budget
    target is ₦0. Do not migrate to Vercel or a paid VPS. The current
    preferred hosting direction is Cloudflare Pages for the web app and
    Cloudflare Workers for suitable edge/API gateway functions, with
    Supabase retained as backend.
4.  **Do not break working features while fixing unrelated ones.** In
    particular, existing Outlook and IMAP/SMTP mailbox connections are
    reported to work; do not rewrite them as part of a Gmail or UI fix.
5.  **No fake success states.** A payment is not successful because a
    browser says so. A subscription or credit purchase must be activated
    only after trusted server-side payment verification.
6.  **Respect the established product design.** Do not replace the
    interface with generic CRM styling, blue accents, or an unrequested
    redesign. Preserve the existing visual language and interaction
    rules below.
7.  **Use the canonical product name `PlikoFlow`.** Remove legacy
    `ProspectFlow` and incorrect `ClickorFlow`/`ClickoFlow`
    product-facing strings when encountered, except where a historical
    repository, migration, or technical identifier must remain unchanged
    for compatibility.
8.  **Inspect before changing.** Read the relevant source files,
    Supabase schema/functions, deployment configuration, and current
    behavior before editing. Make the smallest complete fix, test it,
    and report exactly what changed.
9.  **Do not guess schema names or environment variables.** Inspect the
    repository and Supabase project first. Use existing tables, RPCs,
    and Edge Functions where appropriate; create migrations only when
    required and safe.
10. **Give mobile-friendly, exact deployment instructions** when a
    manual action is required. The owner frequently works from an
    Android phone.

## 2. Product identity and technical architecture

-   Product: **PlikoFlow**
-   Repository: `hygello/Prospectflow` (legacy repository name; do not
    rename the repository without explicit approval).
-   Supabase project reference: `skwpjtbqanhfngvoniqh`.
-   Supabase is the only application backend and remains the source of
    truth for users, prospects, mailbox data, campaigns, subscriptions,
    credits, and application records.
-   Current web hosting: Cloudflare Pages at
    `https://plikoflow.pages.dev`.
-   Cloudflare Worker MCP gateway has been configured at
    `https://plikoflow-mcp.koinos-media.workers.dev`; its MCP endpoint
    is `/mcp`. Verify current deployment and endpoint behavior before
    changing it.
-   Render was previously used, but the owner reported the Render
    service was suspended by its owner. Do not depend on the old Render
    URL or build a new architecture around suspended services.
-   Do not move the app to Vercel or a paid VPS.
-   Keep frontend/backend boundaries secure: public browser code may use
    the Supabase anon/publishable key with proper RLS, but never a
    service-role key or provider secret.

### Architecture expectations

-   Frontend: existing PlikoFlow web application and its current
    source/build structure. Inspect the actual repository before
    assuming a framework or entrypoint.
-   Data/auth/functions: existing Supabase project, Auth, Postgres, RLS,
    and Edge Functions.
-   Hosting: Cloudflare Pages for static/frontend delivery; Cloudflare
    Workers only where the existing architecture requires an edge
    gateway or proxy.
-   External services: Google OAuth, email providers, Flutterwave
    billing, lead-discovery providers, and optional CRM integrations.
-   Do not create a second database or duplicate user identity system.

## 3. Product modules and expected behavior

The following is the product specification. Some items are established
requirements or reported working behavior; others are planned or have
known defects. Verify current code before claiming a feature is
complete.

### 3.1 Authentication and account access

-   Support email/password authentication and Google sign-in.
-   Google sign-in must complete the OAuth callback and restore the
    authenticated session; it must not loop back to the landing page or
    restart sign-in.
-   Configure the exact production redirect/callback URLs in both Google
    Cloud OAuth settings and Supabase Auth provider settings. Diagnose
    `Unsupported provider: provider is not enabled` by checking that
    Google is enabled in Supabase. Diagnose `redirect_uri_mismatch` by
    comparing the exact callback URI, not by changing unrelated frontend
    code.
-   Preserve login state across refreshes and normal navigation.
-   Password reset/forgot-password flow must send a valid recovery link
    and return users to a working reset-password screen.
-   Distinguish unauthenticated, authenticated-but-unsubscribed,
    access-pending, free-trial, active subscription, expired
    subscription, and owner account states.
-   Do not grant paid access based solely on frontend flags, query
    parameters, local storage, or a user-editable profile field.

### 3.2 First-run onboarding

Provide a useful first-run checklist that guides a new user through: 1.
Connecting a mailbox. 2. Running a lead search. 3. Importing or adding
prospects. 4. Creating or launching a campaign.

Checklist state should reflect real completion data and persist
appropriately. Avoid a blocking skeleton or loader that prevents access
to the dashboard.

### 3.3 Lead Finder / prospect discovery

Lead Finder is a central PlikoFlow feature. It discovers business
prospects using supported search and open-data sources, then allows
relevant prospects to be saved into the CRM.

Requirements: - Support the configured categories, including schools,
dentists, clinics, pharmacies, restaurants, hotels, gyms, and other
business categories already present in the application. - Support
Nigeria-focused discovery and apply the selected country/location
constraints to the actual query and result filtering. - Do not return
job listings or job-board pages as business prospects. Exclude
irrelevant Indeed/LinkedIn job-posting results. - Avoid directory-only
result pages where the user asked for actual businesses or
decision-makers. - Preserve useful source attribution and original
website/contact details. - Deduplicate results before saving; do not
create repeated prospect records for the same business/contact. -
Respect search quotas and credit balances. A search must not silently
bypass plan limits. - Handle provider failures explicitly and report
useful errors. Do not silently substitute providers the owner has
rejected. - Current/previously explored sources include Tavily, Exa,
Gemini via an Edge Function secret, OpenStreetMap, and open-data
approaches such as Overture, Wikidata, GitHub, and targeted crawling.
Inspect current provider adapters and secrets before enabling or
removing a source. - Do not add Perplexity. The owner has rejected
Bing/DDG fallback behavior and does not want job-board results. -
OpenStreetMap and other free/open datasets may supplement discovery, but
do not replace the existing UI or Supabase backend. - Scraping must
comply with applicable terms, robots restrictions, privacy rules, and
rate limits. Do not bypass access controls or authentication.

### 3.4 CRM / Prospects

-   Users must be able to add, edit, and delete prospects.
-   Add/Delete operations must persist to Supabase and remain correct
    after refresh.
-   Support manual pipeline-stage changes.
-   Maintain prospect details, source, contact information, notes, and
    relevant activity history where the existing schema supports them.
-   Prevent duplicate records and prevent one user's records from being
    visible to another user.
-   Provide clear empty, loading, success, and failure states.
-   A delete action should be deliberate and should not leave a stale
    row in the UI if the database operation fails.

#### Pipeline stages and colors

Use these established stages and colors unless the existing production
implementation has a documented compatibility reason:

  Stage            Color
  ---------------- -----------
  New              `#94A3B8`
  Qualified        `#FACC15`
  Contacted        `#F97316`
  Replied          `#34D399`
  Customer         `#A78BFA`
  Not interested   `#52525B`

Campaign automation may update a prospect from New/Qualified to
Contacted when an email is successfully sent, and to Replied when an
incoming response is received. It must **never overwrite Customer or Not
interested** automatically.

### 3.5 Inbox and mailbox connections

-   Mailbox settings are available in the Settings → Mailbox area.
-   Outlook and IMAP/SMTP are reported working. Preserve them.
-   Gmail connection has been reported as broken and should be fixed
    without regressing Outlook or IMAP/SMTP.
-   Brevo/Resend are separate email-delivery options; do not confuse
    them with a user's connected mailbox.
-   Inbox messages must render links as real, clickable links. Do not
    display a URL merely as unlinked text when it is intended to be
    opened.
-   Link handling must be safe: sanitize/validate URLs, use safe link
    attributes, and do not render untrusted HTML directly.
-   Incoming messages should be associated with the correct
    prospect/thread when possible.
-   Incoming replies, including out-of-office/automatic replies and
    messages routed to spam where the provider exposes them, should be
    handled consistently with the campaign-stage rules. Do not overwrite
    Customer or Not interested.
-   Provide clear send, sync, authentication, and provider error states.
-   Never expose mailbox passwords, OAuth refresh tokens, or vault keys
    in client-visible data.

### 3.6 Campaigns and outreach

-   Users can create and manage outreach campaigns using a
    connected/active mailbox.
-   Use the existing active-mailbox lookup/function (previously referred
    to as `find-active-mailbox`) rather than inventing a parallel
    mailbox-selection mechanism.
-   Sending an email successfully should update the associated prospect
    to Contacted, unless the prospect is already Customer or Not
    interested.
-   Receiving a reply should update the associated prospect to Replied,
    unless already Customer or Not interested.
-   Do not mark Contacted before a send has actually succeeded.
-   Provide unsubscribe links and process unsubscribe requests into a
    do-not-email/suppression list.
-   Respect suppression, bounced addresses, and provider delivery
    failures. Bounced addresses must be added to do-not-email handling
    as specified by the product's existing data model.
-   Do not send to unsubscribed, bounced, or otherwise suppressed
    contacts.
-   Keep campaign activity auditable and avoid duplicate sends caused by
    retries or repeated clicks.
-   Make unsubscribe handling robust, public-facing, and easy to use
    without requiring the recipient to sign in.

### 3.7 WhatsApp and phone calling

-   WhatsApp number connection belongs in Settings → Mailbox area,
    alongside communication connection settings.
-   When Lead Finder finds a valid WhatsApp-capable phone number, expose
    the appropriate WhatsApp contact action.
-   Calling should use the device's native phone dialer to avoid
    per-minute calling API costs.
-   Call history is assisted/manual: the user places the call through
    the native dialer, returns to PlikoFlow, and logs the outcome.
-   Do not claim a call was completed or record a successful outcome
    merely because the dialer was opened.
-   Validate phone-number formatting and country context, especially for
    Nigerian numbers.

### 3.8 Integrations and webhooks

Offer integrations using recognizable company logos/identity where
available, not one generic CRM icon. Relevant options include: - Google
Sheets - Airtable - Make - Zoho - HubSpot

Webhook setup should prefer a straightforward webhook URL input where
that is sufficient. Do not add unnecessary API-key setup or expose
integration secrets in the frontend. n8n was abandoned by the owner
after setup failures; do not make it a required dependency.

Integrations should: - Clearly show connection/configuration status. -
Validate endpoint URLs and payload shape. - Avoid leaking prospect data
to an endpoint without explicit user configuration. - Handle retries
safely and prevent duplicate event delivery where possible. - Enforce
per-user authorization and appropriate RLS.

### 3.9 Settings and profile

-   Keep settings organized and consistent with the existing design.
-   The profile-name card should be clickable to configure mailbox
    sender identity/customization.
-   Sender customization may support up to 3 uploaded images per user,
    each no larger than 5 KB, as specified by the owner.
-   Validate file type by inspecting actual file content where feasible,
    not only the filename or MIME header. Enforce size and count on the
    server as well as in the UI.
-   Store uploaded assets securely and scope them to the correct user.
-   Do not expose another user's profile or mailbox customization
    assets.

### 3.10 Dashboard and navigation

-   Desktop sidebar must open/close using the menu control.
-   Avoid blocking dashboard rendering with an unnecessary skeleton
    loader.
-   Toasts, popups, dialogs, empty states, and error messages must
    follow the same design system.
-   On mobile, controls must be usable with touch and avoid hidden or
    overlapping actions.

## 4. Design system and interaction policy

PlikoFlow must not look like a generic CRM template.

### Visual direction

-   Black/white liquid-glass visual language with restrained red/orange
    accents.
-   Red accent in the supplied redesign preview: `#E5484D`.
-   Primary orange used in the established pipeline/action palette:
    `#F97316`.
-   Typography: Inter and Space Grotesk.
-   No blue accent theme.
-   Keep the interface uncluttered and deliberate.
-   Use real integration logos when available.

### Layout and sizing rules

-   Spacing scale: 8 / 12 / 16 / 24.
-   Card padding: 16.
-   Section gap: 20.
-   Row minimum height: 64.
-   Tap targets: at least 44 × 44 px.
-   Page title: 32 px.
-   Section title: 20 px.
-   Row text: 16 px semibold.

### Interaction rules

-   Prospect/inbox swipe-to-delete: the delete action should be revealed
    by the swipe; do not leave a permanent visible red button behind
    each row.
-   Support hold/slide selection where already designed.
-   Keep desktop navigation toggle behavior.
-   Preserve login state.
-   Avoid loading states that block otherwise usable content.
-   Ensure links in inbox messages are tappable and open correctly.
-   Keep touch targets accessible and keyboard behavior reasonable.
-   Do not redesign screens when the task is a narrow functional fix.

## 5. Billing, subscriptions, and credits

Billing is security-sensitive. Treat the database as the source of truth
and Flutterwave as the payment processor. The browser may initiate
checkout but must never decide that payment has succeeded.

### 5.1 Provider and checkout flow

-   Preferred payment provider: **Flutterwave**.
-   Do not replace Flutterwave with Paystack or another provider without
    explicit approval.
-   A temporary redirect to Flutterwave-hosted checkout is acceptable.
-   The hosted checkout should collect the payment details supported by
    Flutterwave; do not maintain a broken duplicate billing-address form
    in PlikoFlow if Flutterwave checkout already handles the required
    fields.
-   The backend must create/initialize the transaction using a secret
    held only in Supabase Edge Function secrets or another secure server
    environment.
-   The frontend receives only the checkout URL/reference needed to
    redirect.
-   On return from checkout, the frontend must display a
    pending/verifying state until the backend verifies the transaction.
-   Verify the transaction server-side using Flutterwave's trusted
    verification endpoint and secret key. Validate at minimum:
    -   transaction status is successful;
    -   transaction/reference matches the locally created payment
        record;
    -   amount matches the expected amount;
    -   currency matches the expected currency;
    -   the transaction belongs to the correct user/order;
    -   the transaction has not already been applied.
-   Use signed webhook verification where webhooks are configured. Treat
    browser redirect parameters as untrusted.
-   Make payment processing idempotent: repeated webhooks, refreshes,
    and retries must not grant duplicate subscriptions or credits.
-   Only after successful verification should the backend
    activate/extend a subscription or add purchased credits.
-   If verification fails, remains pending, or does not match the
    expected transaction, do not grant access or credits. Show a clear
    status and allow safe retry/support flow.
-   Keep Flutterwave secret keys out of frontend code, repository files,
    and logs.
-   Previously, configuration was blocked pending a valid
    `FLW_SECRET_KEY`; the owner had seen Flutterwave v4 Client ID/Client
    Secret but the required v3 Secret Key was not confirmed. Inspect the
    current implementation and current Flutterwave account configuration
    before changing secrets. Never fabricate a key.

### 5.2 Access states and gating

Model and enforce these states server-side: - Owner account / explicitly
entitled owner. - Free trial available. - Free trial used. - Access
pending / payment required. - Active paid subscription. - Expired
subscription. - Payment pending or failed. - Credit balance available /
exhausted.

Rules: - Owner access is free and must not accidentally be charged or
blocked by ordinary subscription gates. - A special free-forever account
was requested previously; preserve it only if an explicit entitlement
already exists in the current database/configuration. Do not hard-code
an email address or grant this entitlement based on a client-controlled
field. - Ordinary users should be required to pay before full access,
subject to the one-free-search trial. - Provide one free trial search
before payment. - Trial usage must be enforced atomically server-side so
concurrent requests cannot consume multiple free trials or bypass the
limit. - After the trial, enforce the subscription/search allowance and
credit balance on every relevant server endpoint, not only by hiding
frontend buttons. - Give meaningful errors such as
`Subscription required` and `Search limit reached`. - Do not let local
storage, browser state, modified requests, or direct API calls bypass
the billing gate.

### 5.3 Search quota and credits

Latest stated baseline: - **30 searches per month** for the applicable
subscription plan (the owner previously discussed 15 and 50; 30 is the
latest stated target). - Credit packs add additional searches. - Latest
rule: **1 credit = 1 additional search**. - Previously discussed credit
pack sizes: 10 / 20 / 30 / 40 / 50 / 60 / 100 credits. - A previous
example mentioned 28/30 searches remaining and ₦7,000 for 10 additional
credits. Treat this as an example, not a verified current price. - Do
not decrement a credit for failed, rejected, or duplicate requests.
Define exactly when a search is billable and make the deduction
atomic. - Avoid double deductions on network retries by using a unique
request/idempotency key. - Show remaining monthly searches, remaining
credits, and reset/expiry details clearly. - Never allow a negative
balance. - Record credit purchases and deductions in an auditable
ledger; do not rely only on a mutable balance field.

### 5.4 Previously discussed subscription pricing

The owner previously proposed the following amounts and durations:

  Duration      Previously discussed amount
  ----------- -----------------------------
  1 month                              \$50
  2 months                            \$100
  3 months                            \$150
  6 months                            \$300
  12 months                           \$600

These are **previously discussed proposal values, not confirmed live
catalog prices**. Do not publish, charge, or hard-code them as current
prices without checking the active billing catalog and obtaining owner
confirmation. Confirm the currency, Flutterwave-supported charge
currency, tax/fee treatment, and display currency from the actual
implementation before launch.

### 5.5 Subscription lifecycle

-   A verified purchase should activate the selected plan and set
    accurate start/end timestamps.
-   Renewals should extend from the current valid expiry when
    appropriate, rather than accidentally shortening an existing
    subscription.
-   Expired subscriptions must lose paid access according to policy,
    while preserving user data.
-   Failed or abandoned checkout must not activate a plan.
-   Refunds, chargebacks, reversals, and disputed transactions must be
    represented and handled according to verified provider events and
    the product's policy.
-   Store a transaction reference, amount, currency, provider status,
    user, selected plan/pack, verification timestamps, and idempotency
    information.
-   Never store raw card details.

### 5.6 Suggested billing data model (adapt to existing schema)

Do not create these tables blindly. Inspect current Supabase schema
first and reuse/extend existing structures. The logical model should
cover:

-   `plans`: plan identifier, name, duration, price, currency, monthly
    search allowance, active flag.
-   `subscriptions`: user, plan, status, start/end, provider, latest
    verified transaction.
-   `payments`: user, provider, unique transaction reference, amount,
    currency, status, product type, verification metadata/timestamps.
-   `credit_balances` or equivalent: user and current available credits,
    if a cached balance is needed.
-   `credit_ledger`: immutable entries for purchase, deduction, refund,
    and administrative adjustment; include source payment/request
    reference.
-   `usage_events`: user, action, timestamp, request/idempotency key,
    result, quota period.
-   `entitlements`: explicit owner/free-forever/manual access grants
    with reason, scope, issuer, and audit metadata.

Recommended invariants: - Unique provider transaction reference. -
Unique idempotency key for each usage deduction. - Credit balance
changes and ledger writes occur in one database transaction/RPC. -
Payment verification and entitlement changes are atomic. - RLS prevents
users from reading or changing other users' billing records. - Only
trusted server functions can mark a payment verified or grant
entitlements. - Client users cannot update their own plan, paid status,
credits, or owner entitlement.

### 5.7 Billing UI requirements

-   Clearly display plan name, billing period, amount, currency,
    included monthly searches, and available credits.
-   Show one free search trial clearly when available.
-   Show remaining monthly searches and credit balance.
-   Provide a clear checkout action and a pending/verifying state.
-   Show success only after backend verification confirms activation.
-   Show useful failure/pending messages and a way to retry verification
    safely.
-   Do not use a fake "Payment verified" screen or optimistic
    subscription activation.
-   Do not charge the owner account.
-   Make access-pending and subscription-required screens consistent
    with PlikoFlow's design.

## 6. Security, privacy, and data integrity

-   Enable and verify RLS on all user-owned tables.
-   Scope every prospect, message, campaign, mailbox, integration,
    subscription, payment, and usage record to its owner/user/tenant.
-   Do not trust `user_id`, role, plan, owner status, price, credit
    quantity, or payment status supplied by the browser.
-   Verify identity from the authenticated Supabase session inside
    server-side functions.
-   Keep privileged operations inside Supabase Edge Functions or secure
    database functions with appropriately restricted execution.
-   Do not expose secrets in frontend bundles or logs.
-   Validate and sanitize user inputs, URLs, uploaded files, webhook
    payloads, and email content.
-   Use safe HTML rendering for email bodies and safe URL handling for
    links.
-   Rate-limit sensitive endpoints such as login-adjacent flows, lead
    search, checkout initialization, and webhook processing.
-   Audit privileged changes, billing adjustments, and integration
    events.
-   Preserve existing user data and encryption compatibility during
    migrations.
-   Make migrations additive and reversible where practical. Back up
    before destructive schema changes.
-   Do not disable RLS as a quick fix.

## 7. Known defects and launch-readiness checklist

The following issues have been reported and should be checked against
the current live build before launch:

-   [ ] Gmail connection works end-to-end without breaking Outlook or
    IMAP/SMTP.
-   [ ] Google OAuth provider is enabled and callback URLs match
    exactly.
-   [ ] OAuth returns to the authenticated app, not the landing
    page/sign-in loop.
-   [ ] Forgot-password link and reset flow work.
-   [ ] Add prospect persists.
-   [ ] Delete prospect persists.
-   [ ] Manual pipeline stage changes persist.
-   [ ] Inbox links are clickable.
-   [ ] Unsubscribe link works and suppresses future sends.
-   [ ] Bounced addresses enter do-not-email handling.
-   [ ] Campaign send/reply stage automation follows the Customer/Not
    interested protection rule.
-   [ ] First-run checklist reflects mailbox/search/import/campaign
    completion.
-   [ ] Billing checkout initializes using a valid server-side
    Flutterwave secret.
-   [ ] Payment verification is server-side and idempotent.
-   [ ] Subscription and credit balances update only after verified
    payment.
-   [ ] One free search is enforced server-side.
-   [ ] Monthly quota and credit deductions cannot be bypassed or
    double-counted.
-   [ ] Meaningful errors appear for `Subscription required` and
    `Search limit reached`.
-   [ ] Owner entitlement is preserved.
-   [ ] No service-role key, provider secret, or encryption key is
    exposed.
-   [ ] Cloudflare Pages deployment builds from the correct
    repository/root directory.
-   [ ] Production app uses the intended Cloudflare URL and does not
    bounce to the suspended Render URL.
-   [ ] MCP gateway endpoint `/mcp` is tested independently if MCP
    functionality is being changed.

## 8. Deployment and operations

-   Current frontend deployment target: Cloudflare Pages,
    `https://plikoflow.pages.dev`.
-   Repository: `hygello/Prospectflow`, branch and build settings must
    be inspected before deployment.
-   A prior Pages build failed with `root directory not found`; confirm
    the configured root directory actually exists in the repository. Do
    not guess a directory.
-   Avoid reintroducing dependencies on suspended Render services.
-   Do not use Vercel or a paid VPS.
-   Supabase remains the backend.
-   Keep environment variables configured in the appropriate Cloudflare
    or Supabase secret store, never committed to Git.
-   After deployment, verify the production URL, authentication
    callback, core dashboard, lead search, prospect CRUD, mailbox, and
    billing return/verification flows.
-   Do not state "deployed successfully" until the hosting platform
    confirms the deployment and a smoke test passes.
-   Provide concise, exact, mobile-friendly manual steps when the owner
    must click a dashboard control.

## 9. Engineering workflow for agents

For every task:

1.  **Restate the requested outcome internally** and identify the
    affected module and invariants.
2.  **Inspect the repository**: entrypoints, relevant components,
    services, tests, package scripts, environment variable references,
    and deployment config.
3.  **Inspect Supabase safely** when the task touches data, auth, RLS,
    Edge Functions, quotas, or billing. Read before writing.
4.  **Trace the complete user journey**, including frontend, API/Edge
    Function, database, provider callback/webhook, and error states.
5.  **Implement the smallest complete change**. Avoid unrelated
    refactors or UI changes.
6.  **Add/update tests** for success, failure, authorization, duplicate
    requests, and boundary cases.
7.  **Run available checks**: lint, typecheck, tests, build, and
    targeted smoke tests.
8.  **Review the diff** for secret exposure, destructive SQL, changed
    encryption behavior, broken working integrations, and legacy
    branding.
9.  **Deploy only with authorization and a verified target**. Do not
    trigger destructive production operations without explicit approval.
10. **Report** files changed, behavior fixed, tests run/results,
    deployment status, any manual action required, and anything not
    verified.

### Required billing test cases

At minimum test: - valid successful payment; - failed payment; - pending
payment; - wrong amount; - wrong currency; - wrong user/reference; -
duplicate webhook; - repeated browser return; - replayed verification
request; - expired subscription; - subscription extension; - owner
account; - unused free trial; - already-used free trial; - monthly quota
exhausted; - available credit; - zero credits; - concurrent search
requests; - failed search does not consume credit; - repeated request
with same idempotency key does not double-deduct.

## 10. Definition of done

A task is complete only when: - The requested behavior works end-to-end,
not merely in a mock or frontend-only state. - Existing production data
and unrelated working features are preserved. - Authorization and RLS
are correct. - Loading, empty, success, and failure states are
handled. - Relevant tests/build checks pass, or failures are explicitly
reported. - No secrets or sensitive data are exposed. - The UI follows
PlikoFlow's design system. - Billing and access changes are verified
server-side. - Deployment is confirmed rather than assumed. - The owner
receives a concise, factual change report.

## 11. Unresolved items agents must not invent

Before final production billing release, verify from the current project
and owner: - The final live subscription price catalog and currency. The
dollar amounts in this document are historical proposals only. - The
final credit-pack prices. ₦7,000 for 10 credits was an example, not a
confirmed catalog. - The exact free-forever entitlement record, if one
exists. - The current Flutterwave API credential type and whether a
valid `FLW_SECRET_KEY` is configured securely. - The actual Supabase
table/function names and whether existing quota/payment ledger logic
already exists. - The final monthly quota configuration if the live
database differs from the latest 30-search target.

When uncertain, inspect the current implementation and ask the owner one
focused question rather than silently inventing a price, schema,
entitlement, or payment rule.