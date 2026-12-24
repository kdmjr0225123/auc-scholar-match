// Runtime plumbing shared by the Pro edge functions (resume-strengthen,
// essay-critique): CORS, auth, Pro entitlement check, and the model call.
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const GROQ_API_KEY = Deno.env.get("GROQ_API_KEY");

// Same model and provider as the free resume review, so behavior and cost are
// predictable across the product. The design doc promises drafts are sent
// for critique only and never used for training: confirm Groq's current data
// terms (and any zero-retention setting) still say that before the pilot.
export const GROQ_MODEL = "openai/gpt-oss-120b";

export const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

export function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
}

export class HttpError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export interface ProCaller {
  userId: string;
  admin: SupabaseClient;
}

/** Resolves the caller from their JWT and refuses anyone without an active Pro entitlement. */
export async function requireProCaller(req: Request): Promise<ProCaller> {
  if (!GROQ_API_KEY) throw new HttpError(500, "not_configured", "Pro coaching isn't set up yet.");

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) throw new HttpError(401, "unauthorized", "Missing authorization.");

  const callerClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData, error: userError } = await callerClient.auth.getUser();
  if (userError || !userData?.user) throw new HttpError(401, "unauthorized", "Not authenticated.");

  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);
  const { data: isPro, error: proError } = await admin.rpc("is_pro", { _user_id: userData.user.id });
  if (proError) throw proError;
  if (!isPro) throw new HttpError(403, "not_pro", "This is an Elevaid Pro feature.");

  return { userId: userData.user.id, admin };
}

// Per-user daily AI quota (Groq spend control), enforced by the
// consume_ai_quota RPC in migration
// 20261224020000_guardrail_hardening_stories_rls_ai_quota.sql.
// Consume-on-attempt: failed model calls still cost, and the limits
// absorb retries. Until that migration is applied the RPC does not
// exist; that one case fails open (with a log) so redeploying these
// functions before applying the migration cannot break coaching.
// Any other quota error still throws.
export const AI_DAILY_LIMITS: Record<string, number> = {
  essay_critique: 20,
  resume_strengthen: 20,
  resume_review: 10,
};

export function isMissingQuotaRpc(error: unknown): boolean {
  const e = error as { code?: string; message?: string } | null;
  if (!e) return false;
  return (
    e.code === "PGRST202" ||
    e.code === "42883" ||
    /consume_ai_quota/.test(e.message ?? "")
  );
}

export async function enforceAiQuota(
  admin: SupabaseClient,
  userId: string,
  feature: keyof typeof AI_DAILY_LIMITS,
): Promise<void> {
  const { data: allowed, error } = await admin.rpc("consume_ai_quota", {
    _user_id: userId,
    _feature: feature,
    _daily_limit: AI_DAILY_LIMITS[feature],
  });
  if (error) {
    if (isMissingQuotaRpc(error)) {
      console.warn("consume_ai_quota not applied yet; AI quota not enforced");
      return;
    }
    throw error;
  }
  if (!allowed) {
    throw new HttpError(
      429,
      "rate_limited",
      "You've hit today's coaching limit. It resets tomorrow \u2014 your drafts are saved.",
    );
  }
}

/** One JSON-mode chat call with a hard timeout. Returns the parsed object. */
export async function callModelJson(system: string, user: string, timeoutMs = 30_000): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      signal: controller.signal,
      headers: { Authorization: `Bearer ${GROQ_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: GROQ_MODEL,
        temperature: 0.2,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
    });
  } catch (err) {
    console.error("Model request failed:", err);
    throw new HttpError(504, "timeout", "Coaching is taking too long right now. Please try again.");
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    console.error("Model API error:", res.status, await res.text());
    throw new HttpError(502, "model_failed", "Coaching is temporarily unavailable. Please try again shortly.");
  }

  const body = await res.json();
  const content: string | undefined = body?.choices?.[0]?.message?.content;
  if (!content) throw new Error("Empty response from model.");
  const cleaned = content.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "");
  try {
    return JSON.parse(cleaned);
  } catch {
    console.error("Unparseable model output:", content.slice(0, 500));
    throw new Error("Model returned invalid JSON.");
  }
}

export function handleError(err: unknown, fnName: string): Response {
  if (err instanceof HttpError) return jsonResponse({ error: err.code, message: err.message }, err.status);
  console.error(`${fnName} error:`, err);
  return jsonResponse({ error: "internal_error", message: "Something went wrong. Please try again." }, 500);
}
