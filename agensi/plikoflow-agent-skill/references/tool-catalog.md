# PlikoFlow MCP tool catalog

The live MCP `tools/list` response is authoritative. This catalog documents the tools provided by the current PlikoFlow MCP implementation.

| Tool | Purpose | Side effects |
|---|---|---|
| `get_account_status` | Read subscription/access state | None |
| `get_credit_balance` | Read purchased search-credit balance | None |
| `search_leads` | Search for leads | May consume trial, monthly quota, or credits under PlikoFlow rules |
| `list_prospects` | Read saved prospects | None |
| `import_discovered_lead` | Save a discovered lead | Creates a prospect; server checks lead ownership/access |
| `add_prospect` | Add a manually supplied prospect | Creates a prospect; active access required |
| `update_prospect` | Update prospect fields/status | Updates one owned prospect; active access required |
| `delete_prospect` | Delete one owned prospect | Destructive; explicit user confirmation required |
| `generate_outreach_draft` | Generate personalized email copy | Creates/returns draft content; does not send |
| `list_campaigns` | Read campaign records | None |
| `create_campaign_draft` | Create a campaign draft | Creates a draft; active access required |
| `update_campaign_draft` | Edit a draft campaign | Updates draft only; active access required |
| `delete_campaign_draft` | Delete a draft campaign | Destructive; explicit user confirmation required |
| `list_inbox_messages` | Read recent inbox messages | None |
| `suggest_inbox_reply` | Generate a suggested reply | Draft only; does not send |

## Key inputs

### search_leads
- `niche` (required): 2–100 characters.
- `location` (optional): up to 100 characters.
- `target_type`: `businesses`, `creators`, `professionals`, or `both`.
- `keywords`: up to 8 strings, each up to 60 characters.
- `sources`: websites, directories, Instagram, Facebook, TikTok, Pinterest, Reddit, Quora, LinkedIn, YouTube, or X.
- `deep_search`: boolean.
- `minimum_score`: integer 0–100.

### list_prospects
- `limit`: 1–50 (default 20).
- `status`: `new`, `qualified`, `contacted`, `replied`, `customer`, `not_interested`.
- `search`: company-name search string.

### add_prospect
- Required: `company_name`.
- Optional: `contact_name`, `email`, `phone`, `website`, `industry`, `location`, `notes`.
- New prospects are created with status `new` and source `AI Agent`.

### update_prospect
- Required: `prospect_id`.
- Optional editable fields: `company_name`, `contact_name`, `email`, `phone`, `website`, `industry`, `location`, `notes`, `status`.
- A null value clears nullable text fields.

### Campaign draft tools
- `create_campaign_draft`: `name` required; `subject` and `body` optional.
- `update_campaign_draft`: `campaign_id` required; `name`, `subject`, and `body` optional.
- `delete_campaign_draft`: `campaign_id` required; only records still in draft status are deleted.

### Inbox tools
- `list_inbox_messages`: `limit` 1–30, optional `direction` inbound/outbound, optional `unread_only`.
- `suggest_inbox_reply`: requires `message_id`.

The server enforces authenticated identity. The client must not pass a user ID to select another workspace.
