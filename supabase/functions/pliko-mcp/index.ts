import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { McpServer } from "npm:@modelcontextprotocol/sdk@1.25.3/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "npm:@modelcontextprotocol/sdk@1.25.3/server/webStandardStreamableHttp.js";
import { pipeline } from "npm:@supabase/middleware@1.0.0";
import { withOAuthProtectedResource, withSupabase } from "npm:@supabase/server@1.9.2";
import { z } from "npm:zod@4.3.6";

type UserClient = any;
const json = (value: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }] });
const fail = (message: string) => ({ isError: true, content: [{ type: "text" as const, text: message }] });

async function accountAccess(supabase: UserClient, user: any) {
  const lifetime = user?.app_metadata?.lifetime_access === true &&
    user?.app_metadata?.access_grant === "complimentary_lifetime";
  const { data, error } = await supabase
    .from("subscriptions")
    .select("price_id,status,starts_at,ends_at,created_at")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(10);
  if (error) throw error;
  const rows = data || [];
  const active = rows.find((row: any) =>
    row.status === "active" &&
    (!row.ends_at || new Date(row.ends_at).getTime() > Date.now())
  );
  const expired = rows.some((row: any) =>
    row.status === "expired" ||
    ((row.status === "active" || row.status === "cancelled") &&
      !!row.ends_at && new Date(row.ends_at).getTime() <= Date.now())
  );
  const hasAccess = !!active || lifetime;
  return {
    active: hasAccess,
    lifetime,
    read_only: !hasAccess && expired,
    access_pending: !hasAccess && !expired,
    access_state: hasAccess ? "active" : expired ? "read_only" : "pending",
    plan: active?.price_id || (lifetime ? "complimentary_lifetime" : null),
    subscription_ends_at: active?.ends_at || null,
  };
}

async function invokeFunction(supabase: UserClient, name: string, body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (error) throw new Error(error.message || "PlikoFlow could not complete that action.");
  if (data?.error) throw new Error(String(data.error));
  return data;
}

Deno.serve(
  pipeline(
    [withOAuthProtectedResource({ resourceServer: "https://prospectflow-google-search.onrender.com/mcp", authorizationServer: "https://skwpjtbqanhfngvoniqh.supabase.co/auth/v1" }), withSupabase({ auth: "user" })],
    async (_req, { supabase }) => {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError || !authData?.user) {
        return new Response("Authentication required.", { status: 401 });
      }
      const user = authData.user;
      const server = new McpServer({
          name: "PlikoFlow",
          version: "1.0.0",
        });

        server.registerTool(
          "get_account_status",
          {
            title: "Get PlikoFlow account status",
            description: "Check the signed-in user's PlikoFlow subscription, renewal state, and whether the workspace is read-only.",
            inputSchema: {},
            annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
          },
          async () => {
            try {
              return json(await accountAccess(supabase, user));
            } catch {
              return fail("Could not retrieve PlikoFlow account status.");
            }
          },
        );

        server.registerTool(
          "search_leads",
          {
            title: "Search for sales leads",
            description: "Search PlikoFlow for businesses, creators, or professionals. This uses the user's existing monthly search allowance or purchased credits. Search credits and subscription limits are enforced by PlikoFlow.",
            inputSchema: {
              niche: z.string().min(2).max(100),
              location: z.string().max(100).optional(),
              target_type: z.enum(["businesses", "creators", "professionals", "both"]).default("businesses"),
              keywords: z.array(z.string().max(60)).max(8).default([]),
              sources: z.array(z.enum(["websites", "directories", "instagram", "facebook", "tiktok", "pinterest", "reddit", "quora", "linkedin", "youtube", "x"])).max(11).default(["websites", "instagram", "facebook", "tiktok", "linkedin", "youtube", "x"]),
              deep_search: z.boolean().default(false),
              minimum_score: z.number().int().min(0).max(100).optional(),
            },
            annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
          },
          async (args) => {
            try {
              const data = await invokeFunction(supabase, "lead-finder", args as Record<string, unknown>);
              return json(data);
            } catch (error) {
              return fail(error instanceof Error ? error.message : "Lead search failed.");
            }
          },
        );

        server.registerTool(
          "list_prospects",
          {
            title: "List saved prospects",
            description: "Retrieve prospects saved in the signed-in user's PlikoFlow workspace. Results are scoped to the user's own account.",
            inputSchema: {
              limit: z.number().int().min(1).max(50).default(20),
              status: z.enum(["new", "qualified", "contacted", "replied", "customer", "not_interested"]).optional(),
              search: z.string().max(100).optional(),
            },
            annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
          },
          async ({ limit, status, search }) => {
            try {
              let query = supabase
                .from("prospects")
                .select("id,company_name,contact_name,email,phone,website,industry,location,source,status,notes,buying_signals,buying_signal_score,is_favorite,created_at")
                .order("created_at", { ascending: false })
                .limit(limit);
              if (status) query = query.eq("status", status);
              if (search) query = query.ilike("company_name", "%"+search+"%");
              const { data, error } = await query;
              if (error) throw error;
              return json(data || []);
            } catch {
              return fail("Could not retrieve saved prospects.");
            }
          },
        );

        server.registerTool(
          "import_discovered_lead",
          {
            title: "Save a discovered lead",
            description: "Import a lead already found by PlikoFlow into the user's saved prospects. PlikoFlow checks ownership and subscription access.",
            inputSchema: { lead_id: z.string().uuid() },
            annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
          },
          async ({ lead_id }) => {
            try {
              return json(await invokeFunction(supabase, "lead-finder", { action: "import", lead_id }));
            } catch (error) {
              return fail(error instanceof Error ? error.message : "Could not import this lead.");
            }
          },
        );

        server.registerTool(
          "generate_outreach_draft",
          {
            title: "Generate personalized outreach",
            description: "Prepare a personalized email draft for a saved prospect using PlikoFlow's existing website research and AI personalization. It does not send the email.",
            inputSchema: {
              prospect_id: z.string().uuid(),
              campaign_context: z.string().max(500).optional(),
            },
            annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
          },
          async ({ prospect_id, campaign_context }) => {
            try {
              return json(await invokeFunction(supabase, "personalize-outreach", { prospect_id, campaign_context: campaign_context || "" }));
            } catch (error) {
              return fail(error instanceof Error ? error.message : "Could not generate the outreach draft.");
            }
          },
        );

        server.registerTool(
          "list_campaigns",
          {
            title: "List outreach campaigns",
            description: "List campaigns belonging to the signed-in PlikoFlow account. Does not send or modify campaigns.",
            inputSchema: { limit: z.number().int().min(1).max(50).default(20) },
            annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
          },
          async ({ limit }) => {
            try {
              const { data, error } = await supabase
                .from("campaigns")
                .select("id,name,subject,body,status,scheduled_at,connection_id,created_at,updated_at")
                .order("created_at", { ascending: false })
                .limit(limit);
              if (error) throw error;
              return json(data || []);
            } catch {
              return fail("Could not retrieve campaigns.");
            }
          },
        );

        server.registerTool(
          "create_campaign_draft",
          {
            title: "Create an outreach campaign draft",
            description: "Create a draft campaign in the signed-in user's PlikoFlow account. This does not enroll prospects or send emails. Expired subscriptions remain read-only until renewal.",
            inputSchema: {
              name: z.string().min(1).max(120),
              subject: z.string().max(180).optional(),
              body: z.string().max(20000).optional(),
            },
            annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
          },
          async ({ name, subject, body }) => {
            try {
              const access = await accountAccess(supabase, user);
              if (!access.active) return fail(access.read_only ? "Your PlikoFlow workspace is read-only until you renew. Your existing data remains available." : "An active PlikoFlow subscription is required to create campaign drafts.");
              const { data, error } = await supabase
                .from("campaigns")
                .insert({ name, subject: subject || null, body: body || null, status: "draft" })
                .select("id,name,subject,body,status,created_at")
                .single();
              if (error) throw error;
              return json(data);
            } catch (error) {
              return fail(error instanceof Error ? error.message : "Could not create the campaign draft.");
            }
          },
        );

        server.registerTool(
          "list_inbox_messages",
          {
            title: "Read inbox messages",
            description: "Retrieve messages from the signed-in user's PlikoFlow inbox. Message bodies are truncated for safety and response size.",
            inputSchema: {
              limit: z.number().int().min(1).max(30).default(15),
              direction: z.enum(["inbound", "outbound"]).optional(),
              unread_only: z.boolean().default(false),
            },
            annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
          },
          async ({ limit, direction, unread_only }) => {
            try {
              let query = supabase
                .from("inbox_messages")
                .select("id,direction,from_email,to_email,subject,text_body,body,status,received_at,folder_label,is_junk,prospect_id,campaign_id,reply_sentiment,ai_reply_draft")
                .order("received_at", { ascending: false })
                .limit(limit);
              if (direction) query = query.eq("direction", direction);
              if (unread_only) query = query.eq("status", "unread");
              const { data, error } = await query;
              if (error) throw error;
              return json((data || []).map((row: any) => ({
                ...row,
                text_body: String(row.text_body || row.body || "").slice(0, 5000),
                body: undefined,
              })));
            } catch {
              return fail("Could not retrieve inbox messages.");
            }
          },
        );

        server.registerTool(
          "suggest_inbox_reply",
          {
            title: "Draft a reply to an inbox message",
            description: "Generate a suggested reply to an inbound inbox message. This only drafts a response; it does not send email.",
            inputSchema: { message_id: z.string().uuid() },
            annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
          },
          async ({ message_id }) => {
            try {
              return json(await invokeFunction(supabase, "personalize-outreach", { action: "suggest_replies", message_id }));
            } catch (error) {
              return fail(error instanceof Error ? error.message : "Could not draft a reply.");
            }
          },
        );

      const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined });
      await server.connect(transport);
      return transport.handleRequest(_req);
    },
  ),
);
