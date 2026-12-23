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
