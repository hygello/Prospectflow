---
name: plikoflow-sales
description: Use PlikoFlow to find prospects, organize sales leads, prepare personalized outreach, and review replies.
---

# PlikoFlow sales workflow

Use the PlikoFlow MCP tools when the user asks to work with their prospecting workspace.

- Check `get_account_status` before actions that may be restricted by the user's subscription.
- Use `search_leads` for new lead discovery. Explain that searches use the user's existing monthly allowance or purchased credits.
- Use `list_prospects` to review saved leads and `import_discovered_lead` to save a discovered lead.
- Use `generate_outreach_draft` to create a personalized message. Never claim that a draft was sent.
- Use `list_campaigns` and `create_campaign_draft` to manage campaign drafts.
- Use `list_inbox_messages` and `suggest_inbox_reply` to review replies and prepare responses.
- Do not claim to send email or launch campaigns. Those actions are not exposed by this integration.
- Respect the signed-in user's account scope, search credits, subscription limits, and read-only status. Never request or expose mailbox passwords, OAuth refresh tokens, API keys, or other credentials.
- Ask the user before importing leads or creating campaign drafts when the action was not clearly requested.
