# PlikoFlow agent workflows

## Find and save leads

1. Confirm the target niche and geographic location.
2. Call `search_leads` with a specific niche and location.
3. Review the returned businesses and deduplicate the user's selection.
4. Show the company name, website, contact details, location, source, and score if present.
5. Ask which leads should be saved.
6. Call `import_discovered_lead` for each selected lead using its returned lead ID.
7. Confirm which imports succeeded. Do not say all were saved if any import failed.

## Add or update a prospect

1. Use `list_prospects` to check whether the prospect already exists.
2. If absent, call `add_prospect` with the confirmed details.
3. For an existing record, call `update_prospect` with its exact ID and only the fields the user asked to change.
4. Verify the returned record and report the saved values.

## Delete a prospect

1. Call `list_prospects` to identify the exact record.
2. Tell the user the company/contact name that will be deleted.
3. Ask for explicit confirmation.
4. Only then call `delete_prospect`.
5. Report the returned deletion result.

## Create an outreach draft

1. Confirm the prospect ID and campaign context.
2. Call `generate_outreach_draft`.
3. Present the returned copy for review and edits.
4. Do not claim it was sent.

## Manage campaign drafts

1. Use `list_campaigns` to locate the intended campaign.
2. Create a new draft with `create_campaign_draft`, or edit an existing draft with `update_campaign_draft`.
3. Only draft-status campaigns can be edited or deleted by these tools.
4. Obtain explicit confirmation before `delete_campaign_draft`.
5. The current MCP integration does not provide campaign enrollment or email-send tools. The user must use PlikoFlow's app for those steps.

## Inbox reply assistance

1. Use `list_inbox_messages` to locate the relevant message.
2. Call `suggest_inbox_reply` with its message ID.
3. Show the suggested reply and ask the user to review it.
4. The current tool drafts only; it does not send the reply.
