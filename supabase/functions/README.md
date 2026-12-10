# Supabase Edge Function secrets

Set these values in **Supabase Dashboard → Project Settings → Edge Functions → Secrets** before deploying the function changes.

| Secret | Value |
| --- | --- |
| `APP_ORIGIN` | `https://prospectflow-solutions.onrender.com` (the exact public app origin, without a trailing slash) |
| `EMAIL_VAULT_KEY` | A new, unique, high-entropy random secret (at least 32 random bytes) |
| `UNSUBSCRIBE_SECRET` | A separate, unique, high-entropy random secret (at least 32 random bytes) |

Do not reuse the Supabase service-role key for either dedicated secret, and do not commit secret values to this repository.

## Migration behavior

- New mailbox credentials and refreshed OAuth/API tokens are encrypted with `EMAIL_VAULT_KEY`.
- Mailbox readers try `EMAIL_VAULT_KEY` first and then the legacy `SUPABASE_SERVICE_ROLE_KEY`-derived key so existing encrypted credentials continue to work during migration.
- New unsubscribe links are signed with `UNSUBSCRIBE_SECRET`. The unsubscribe endpoint continues to verify older links signed with the legacy service-role-derived key.
- Configure `UNSUBSCRIBE_SECRET` before sending new campaigns; campaign sends fail closed if it is missing.
- Keep the existing service-role key unchanged while legacy encrypted rows and old unsubscribe links may still exist.

`APP_ORIGIN` is used consistently for the app's CORS origin, OAuth return redirects, billing return URLs, and the mail server's app hostname. If the Render custom domain changes, update this secret to the new origin.
