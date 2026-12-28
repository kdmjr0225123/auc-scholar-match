import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { unsubscribePageUrl } from "../_shared/unsubscribe-link.ts";

// One-click unsubscribe for every Elevaid email.
//   POST ?u=<user_id>&t=<token>  -> opts the student out. Used by mail apps
//        (RFC 8058 List-Unsubscribe-Post) and by the elevaid.app/unsubscribe page.
//   GET  ?u=<user_id>&t=<token>  -> redirects to that page, changing nothing, so
//        link scanners can't opt students out.
// The token is an HMAC of the user id keyed with the Vault pipeline secret, so
// links can't be forged for other users.

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`unsubscribe:${message}`));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 40);
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// Any origin may call this: the token, not the origin, is what authorizes it.
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type",
};

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (req.method !== "GET" && req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const url = new URL(req.url);
  const userId = url.searchParams.get("u") ?? "";
  const token = url.searchParams.get("t") ?? "";

  // The page shows its own "link not valid" message for incomplete links.
  if (req.method === "GET") return new Response(null, { status: 303, headers: { Location: unsubscribePageUrl(userId, token) } });

  if (!UUID_RE.test(userId) || token.length !== 40) return json({ error: "invalid_link" }, 400);

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);
  const { data: secret } = await supabase.rpc("pipeline_secret");
  if (typeof secret !== "string" || secret.length < 32) return json({ error: "unavailable" }, 500);
  const expected = await hmacHex(secret, userId);
  if (!timingSafeEqual(expected, token)) return json({ error: "invalid_link" }, 400);

  const { error } = await supabase.from("student_profiles").update({ email_opt_out: true }).eq("user_id", userId);
  if (error) return json({ error: "update_failed" }, 500);
  return json({ ok: true });
});
