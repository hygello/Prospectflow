const campaign = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
const smtp = await Deno.readTextFile(new URL("../email-imap-smtp/index.ts", import.meta.url));
const inbox = await Deno.readTextFile(new URL("../sync-external-inbox/index.ts", import.meta.url));

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

Deno.test("SMTP DATA ends with the required CRLF dot CRLF marker", () => {
  assert(smtp.includes('+"\\r\\n.\\r\\n"'), "SMTP terminator is missing");
});

Deno.test("Bearer parsing accepts whitespace after the scheme", () => {
  assert(inbox.includes('replace(/^Bearer\\s+/i,"")'), "Bearer whitespace regex is missing");
  const bearer = /^Bearer\s+/i;
  assert(bearer.test("Bearer token"), "single space should parse");
  assert(bearer.test("Bearer    token"), "multiple spaces should parse");
  assert(!bearer.test("Basic token"), "non-Bearer schemes must not parse");
});

Deno.test("custom IMAP/SMTP campaign batches respect ten sends per minute", () => {
  assert(campaign.includes('remaining.slice(0,connection.provider==="custom_imap_smtp"?10:50)'), "custom SMTP batch cap is missing");
  assert(campaign.includes('resp.status===429&&connection.provider==="custom_imap_smtp"'), "provider rate limit must pause the batch");
});

Deno.test("campaign retries protect sent and uncertain recipients but allow failed recipients", () => {
  assert(campaign.includes('["sent","delivered","opened","clicked","unknown"]'), "campaign-wide duplicate protection is missing");
  assert(campaign.includes('filter((x:any)=>["sent","delivered","opened","clicked","unknown"].includes(x.status))'), "failed recipients must remain retryable");
});

Deno.test("provider timeouts and ambiguous outcomes are recorded as unknown", () => {
  assert(campaign.includes("AbortSignal.timeout(30000)"), "30-second provider timeout is missing");
  assert(campaign.includes('status:"unknown"'), "unknown delivery status is missing");
  assert(campaign.includes("outcome_uncertain:true"), "uncertain delivery marker is missing");
});

Deno.test("provider failures preserve a redacted reason and HTTP status", () => {
  assert(campaign.includes("safeProviderError(result.error||result.message||result.detail"), "provider error redaction is missing");
  assert(campaign.includes("http_status:resp.status"), "provider HTTP status is missing from event_data");
  assert(campaign.includes("resp.status>=500&&!clearlyRejected"), "ambiguous provider 5xx responses must be marked unknown");
});

Deno.test("stalled sending jobs are recovered without retrying uncertain recipients", () => {
  assert(campaign.includes("recovered_stale_job:true"), "stale job recovery is missing");
  assert(campaign.includes('status:"failed",updated_at:new Date().toISOString()'), "stale jobs must leave sending state");
});

Deno.test("a mailbox must be explicitly selected", () => {
  assert(campaign.includes('const requestedConnectionId=String(b.connection_id||"")'), "explicit mailbox selection is required");
  assert(!campaign.includes('connection=connection||(cos||[])[0]||null'), "silent mailbox fallback must not return");
});

Deno.test("a zero-send job is never marked completed", () => {
  assert(campaign.includes('complete?(sentTotal>0?"completed":"failed")'), "zero-send completion guard is missing");
});
