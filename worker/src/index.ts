/**
 * Avishkar Creations Worker
 * - POST /publish: lets a signed-in admin trigger a Cloudflare Pages rebuild ("Publish changes").
 * - DELETE /account: lets a signed-in customer delete their own account (admin accounts excluded).
 * - POST /suggest: lets a signed-in admin get an AI-suggested product name and description from a photo
 *   (Workers AI vision model; nothing is saved).
 * - POST /enquiry-alert: called by a Supabase database webhook for each new contact-form enquiry;
 *   emails it to the business inbox through Resend. Protected by a shared secret, not by origin.
 * - Cron: a tiny Supabase query twice a day so the free project isn't paused for inactivity.
 * Secrets (deploy hook, Supabase secret key, Resend key, webhook secret) never reach the browser.
 */

import { honestMetals } from "./honest-metals";

interface Env {
  SUPABASE_URL: string;
  SUPABASE_PUBLISHABLE_KEY: string;
  /** Comma-separated exact origins allowed to call the browser-facing routes */
  ALLOWED_ORIGINS: string;
  /** Business inbox that receives enquiry alerts */
  ALERT_EMAIL: string;
  /** Live site address, for links in emails */
  SITE_URL: string;
  /** Workers AI binding (no key needed) */
  AI: Ai;
  /** Secret: Cloudflare Pages deploy hook URL */
  DEPLOY_HOOK_URL: string;
  /** Secret: Supabase secret key, used only to delete a verified customer's account */
  SUPABASE_SECRET_KEY: string;
  /** Secret: Resend API key (sending access only) */
  RESEND_API_KEY: string;
  /** Secret: shared with the Supabase database webhook */
  ENQUIRY_WEBHOOK_SECRET: string;
}

// Cloudflare Pages preview deployments, e.g. https://feat-x.avishkar-creations.pages.dev
const PREVIEW_HOST_SUFFIX = ".avishkar-creations.pages.dev";

function isAllowedOrigin(origin: string | null, env: Env): origin is string {
  if (!origin) return false;
  const exact = env.ALLOWED_ORIGINS.split(",").map((value) => value.trim());
  if (exact.includes(origin)) return true;
  try {
    const url = new URL(origin);
    return url.protocol === "https:" && url.hostname.endsWith(PREVIEW_HOST_SUFFIX);
  } catch {
    return false;
  }
}

function corsHeaders(origin: string): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

function json(body: unknown, status: number, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

function bearerToken(request: Request): string | undefined {
  return request.headers.get("Authorization")?.match(/^Bearer (.+)$/)?.[1];
}

/**
 * Calls is_admin() in Supabase *as the user*. Supabase verifies the token's signature and expiry,
 * and the anonymous role can't run is_admin() at all, so missing or fake tokens fail here.
 */
async function isAdmin(token: string, env: Env): Promise<boolean> {
  const response = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/is_admin`, {
    method: "POST",
    headers: {
      apikey: env.SUPABASE_PUBLISHABLE_KEY,
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: "{}",
  });
  if (!response.ok) return false;
  return (await response.json()) === true;
}

/** Asks Supabase Auth who the token belongs to; null if the token is invalid or expired */
async function getUserId(token: string, env: Env): Promise<string | null> {
  const response = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${token}` },
  });
  if (!response.ok) return null;
  const user = (await response.json()) as { id?: unknown };
  return typeof user.id === "string" ? user.id : null;
}

async function handlePublish(request: Request, env: Env, cors: Record<string, string>): Promise<Response> {
  const token = bearerToken(request);
  if (!token) return json({ error: "Please sign in again." }, 401, cors);

  if (!(await isAdmin(token, env))) {
    return json({ error: "This account can't publish changes." }, 403, cors);
  }

  const hook = await fetch(env.DEPLOY_HOOK_URL, { method: "POST" });
  if (!hook.ok) {
    console.error(`Deploy hook failed with HTTP ${hook.status}`);
    return json({ error: "Couldn't start publishing. Please try again in a minute." }, 502, cors);
  }

  return json({ status: "building" }, 202, cors);
}

/**
 * Deletes the signed-in customer's own account. Their profile and wishlist are removed by the
 * database (on delete cascade). Admin accounts are refused, so they can't be deleted by accident.
 */
async function handleDeleteAccount(request: Request, env: Env, cors: Record<string, string>): Promise<Response> {
  const token = bearerToken(request);
  if (!token) return json({ error: "Please sign in again." }, 401, cors);

  const userId = await getUserId(token, env);
  if (!userId) return json({ error: "Please sign in again." }, 401, cors);

  if (await isAdmin(token, env)) {
    return json({ error: "Admin accounts can't be deleted here." }, 403, cors);
  }

  const response = await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users/${userId}`, {
    method: "DELETE",
    headers: { apikey: env.SUPABASE_SECRET_KEY, Authorization: `Bearer ${env.SUPABASE_SECRET_KEY}` },
  });
  if (!response.ok) {
    console.error(`Account deletion failed with HTTP ${response.status}`);
    return json({ error: "Couldn't delete your account right now. Please try again." }, 502, cors);
  }

  return json({ status: "deleted" }, 200, cors);
}

// ---------- AI product suggestions ----------

const VISION_MODEL = "@cf/meta/llama-4-scout-17b-16e-instruct";
// About 1.5 MB of base64 text: far more than a 768px JPEG needs, so anything bigger is refused
const MAX_IMAGE_CHARS = 1_500_000;

// The shop's naming and writing style. Changing the naming pattern later is an edit here.
const SUGGESTION_SYSTEM_PROMPT = `You write product listings for Avishkar Creations, a handmade jewellery business in Pune, India.
Look at the photo of one piece and write a product name and a short description.

Name rules:
- At most 8 words, in Title Case.
- Structure: [colour] [main bead or material] [type], then "with [main detail]" if there is a pendant, charm or stone worth naming, then "Set" at the very end if matching earrings are visible.
- The type is one of: Necklace, Mangalsutra, Bracelet, Earrings, Pendant, Spectacle Chain. Use the seller category if given.
- For a mangalsutra, name it by the pendant instead of the black beads, for example "Silver-tone Floral Pendant Mangalsutra Set" or "Pink and Green Stone Tanmani Mangalsutra".
- Examples: "Black Crystal Necklace Set with Antique Gold Floral Discs", "Red Loreal Bead Cluster Necklace Set", "Brown Goldstone Square Bead Necklace Set".

Description rules:
- 2 to 3 short, plain sentences in British/Indian English spelling (colour, jewellery).
- Describe what is actually visible: the beads (faceted, round, square), how many pendants or charms and their shape and pattern (filigree, floral, coin, drop), spacers, the clasp, and the earring style (drops, studs, jhumkas, hooks).
- Count pendants and charms accurately. Call a pendant a coin only if it is a plain coin.
- Do not use generic words such as elegant, exquisite, stunning, timeless, sophistication, exuding or perfect.

Honesty rules:
- Use the category, colours and materials the seller gives. Do not contradict them, and do not guess materials beyond them.
- For metal, say "gold-tone", "antique gold-tone", "silver-tone" or "oxidised". Never say real gold or silver or golden metal, and never claim precious stones, real pearls, purity, weight or size.
- Never mention the background, the fabric or leaves around the jewellery, the photo, any watermark, or the brand name.

Reply with only a JSON object and nothing else: {"name": "...", "description": "..."}`;

type SuggestRequest = { image: string; category: string; colours: string[]; materials: string[] };

function cleanList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim().slice(0, 40))
    .filter(Boolean)
    .slice(0, 12);
}

function parseSuggestRequest(body: unknown): SuggestRequest | null {
  if (typeof body !== "object" || body === null) return null;
  const { image, category, colours, materials } = body as Record<string, unknown>;
  if (typeof image !== "string" || !image.startsWith("data:image/jpeg;base64,") || image.length > MAX_IMAGE_CHARS) {
    return null;
  }
  return {
    image,
    category: typeof category === "string" ? category.trim().slice(0, 40) : "",
    colours: cleanList(colours),
    materials: cleanList(materials),
  };
}

/** Pulls {"name","description"} out of the model's reply, tolerating extra text around the JSON */
function parseSuggestion(reply: string): { name: string; description: string } | null {
  const start = reply.indexOf("{");
  const end = reply.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(reply.slice(start, end + 1)) as { name?: unknown; description?: unknown };
    const name = typeof parsed.name === "string" ? parsed.name.replace(/\s+/g, " ").trim() : "";
    const description = typeof parsed.description === "string" ? parsed.description.trim() : "";
    if (name.length < 3 || name.length > 100 || description.length < 20 || description.length > 800) return null;
    return { name: honestMetals(name), description: honestMetals(description) };
  } catch {
    return null;
  }
}

type VisionRunner = { run(model: string, input: Record<string, unknown>): Promise<unknown> };

/** Runs the vision model; on first use, agrees to Meta's license (required once per account) and retries */
async function runVision(env: Env, input: Record<string, unknown>): Promise<unknown> {
  const ai = env.AI as unknown as VisionRunner;
  try {
    return await ai.run(VISION_MODEL, input);
  } catch (error) {
    if (String(error).toLowerCase().includes("agree")) {
      await ai.run(VISION_MODEL, { prompt: "agree" });
      return ai.run(VISION_MODEL, input);
    }
    throw error;
  }
}

async function handleSuggest(request: Request, env: Env, cors: Record<string, string>): Promise<Response> {
  const token = bearerToken(request);
  if (!token) return json({ error: "Please sign in again." }, 401, cors);
  if (!(await isAdmin(token, env))) return json({ error: "This account can't use suggestions." }, 403, cors);

  const input = parseSuggestRequest(await request.json().catch(() => null));
  if (!input) return json({ error: "Please add a photo first." }, 400, cors);

  const details = [
    input.category && `Category: ${input.category}`,
    input.colours.length > 0 && `Colours: ${input.colours.join(", ")}`,
    input.materials.length > 0 && `Materials: ${input.materials.join(", ")}`,
  ]
    .filter(Boolean)
    .join("\n");

  try {
    const result = (await runVision(env, {
      messages: [
        { role: "system", content: SUGGESTION_SYSTEM_PROMPT },
        {
          role: "user",
          content: [
            { type: "text", text: `${details || "No details given."}\n\nWrite the listing for the piece in this photo.` },
            { type: "image_url", image_url: { url: input.image } },
          ],
        },
      ],
      response_format: {
        type: "json_schema",
        json_schema: {
          type: "object",
          properties: { name: { type: "string" }, description: { type: "string" } },
          required: ["name", "description"],
        },
      },
      max_tokens: 400,
      temperature: 0.3,
    })) as { response?: unknown };

    const raw = result.response;
    const suggestion =
      typeof raw === "string"
        ? parseSuggestion(raw)
        : raw !== null && typeof raw === "object"
          ? parseSuggestion(JSON.stringify(raw))
          : null;
    if (!suggestion) {
      console.error("Unexpected suggestion reply:", JSON.stringify(result).slice(0, 500));
      return json({ error: "Couldn't create a suggestion. Please try again." }, 502, cors);
    }
    return json(suggestion, 200, cors);
  } catch (error) {
    console.error("Suggestion failed:", error);
    const message = String(error);
    const limitReached = /429|limit|neuron|capacity/i.test(message);
    return json(
      {
        error: limitReached
          ? "Suggestions are busy or have reached today's free limit. Please try again later."
          : "Couldn't create a suggestion. Please try again.",
      },
      502,
      cors,
    );
  }
}

// ---------- Enquiry email alerts ----------

type Enquiry = {
  name: string;
  phone: string | null;
  email: string | null;
  message: string;
  created_at: string;
};

/** Compares secrets in constant time, so response timing can't reveal how much of a guess was right */
function secretsMatch(given: string | null, expected: string): boolean {
  if (!given || !expected) return false;
  const encoder = new TextEncoder();
  const a = encoder.encode(given);
  const b = encoder.encode(expected);
  if (a.byteLength !== b.byteLength) return false;
  return crypto.subtle.timingSafeEqual(a, b);
}

function optionalText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/** Accepts only an INSERT on enquiries with the expected fields */
function parseEnquiryWebhook(body: unknown): Enquiry | null {
  if (typeof body !== "object" || body === null) return null;
  const { type, table, record } = body as { type?: unknown; table?: unknown; record?: unknown };
  if (type !== "INSERT" || table !== "enquiries" || typeof record !== "object" || record === null) return null;
  const row = record as Record<string, unknown>;
  if (typeof row.name !== "string" || typeof row.message !== "string" || typeof row.created_at !== "string") {
    return null;
  }
  return {
    name: row.name.trim(),
    phone: optionalText(row.phone),
    email: optionalText(row.email),
    message: row.message.trim(),
    created_at: row.created_at,
  };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** wa.me needs digits with a country code; 10-digit numbers are assumed to be Indian (+91) */
function whatsappLink(phone: string): string | null {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 10) return null;
  return `https://wa.me/${digits.length === 10 ? `91${digits}` : digits}`;
}

function indiaTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const formatted = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
  return `${formatted} IST`;
}

function enquiryEmail(enquiry: Enquiry, env: Env): { subject: string; html: string; text: string } {
  const name = enquiry.name.replace(/\s+/g, " ").slice(0, 60) || "a customer";
  const whatsapp = enquiry.phone ? whatsappLink(enquiry.phone) : null;
  const adminUrl = `${env.SITE_URL}/admin/enquiries/`;
  const received = indiaTime(enquiry.created_at);

  const row = (label: string, value: string) =>
    `<tr><td style="padding:6px 16px 6px 0;color:#6b5f5a;vertical-align:top">${label}</td><td style="padding:6px 0">${value}</td></tr>`;

  const html = `<!doctype html>
<html><body style="margin:0;background:#f7f1e8;font-family:Arial,Helvetica,sans-serif;color:#2a2220">
  <div style="max-width:560px;margin:0 auto;padding:32px 24px">
    <p style="margin:0 0 4px;color:#8c6420;font-size:12px;letter-spacing:2px;text-transform:uppercase">Avishkar Creations</p>
    <h1 style="margin:0 0 20px;font-size:22px;color:#1f4d3a">New enquiry from ${escapeHtml(name)}</h1>
    <table style="border-collapse:collapse;font-size:15px">
      ${row("Name", escapeHtml(enquiry.name))}
      ${enquiry.phone ? row("Phone", escapeHtml(enquiry.phone)) : ""}
      ${enquiry.email ? row("Email", `<a href="mailto:${escapeHtml(enquiry.email)}" style="color:#1f4d3a">${escapeHtml(enquiry.email)}</a>`) : ""}
      ${row("Received", escapeHtml(received))}
    </table>
    <div style="margin:20px 0;padding:16px;background:#ffffff;border:1px solid #e5dccd;border-radius:12px;font-size:15px;line-height:1.5;white-space:pre-wrap">${escapeHtml(enquiry.message)}</div>
    <p style="margin:24px 0">
      ${whatsapp ? `<a href="${whatsapp}" style="display:inline-block;margin:0 8px 8px 0;padding:12px 20px;background:#1f4d3a;color:#ffffff;border-radius:999px;text-decoration:none">Reply on WhatsApp</a>` : ""}
      <a href="${adminUrl}" style="display:inline-block;margin:0 8px 8px 0;padding:12px 20px;border:1px solid #1f4d3a;color:#1f4d3a;border-radius:999px;text-decoration:none">Open Enquiries</a>
    </p>
    <p style="margin:0;color:#6b5f5a;font-size:12px">${enquiry.email ? "Press Reply to answer by email." : "No email was given, so reply by phone or WhatsApp."}</p>
  </div>
</body></html>`;

  const text = [
    `New enquiry from ${name}`,
    "",
    `Name: ${enquiry.name}`,
    enquiry.phone ? `Phone: ${enquiry.phone}` : null,
    enquiry.email ? `Email: ${enquiry.email}` : null,
    `Received: ${received}`,
    "",
    enquiry.message,
    "",
    whatsapp ? `Reply on WhatsApp: ${whatsapp}` : null,
    `Open Enquiries: ${adminUrl}`,
  ]
    .filter((line): line is string => line !== null)
    .join("\n");

  return { subject: `New enquiry from ${name}`, html, text };
}

async function handleEnquiryAlert(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (!secretsMatch(request.headers.get("x-webhook-secret"), env.ENQUIRY_WEBHOOK_SECRET)) {
    return json({ error: "Unauthorized" }, 401);
  }

  const enquiry = parseEnquiryWebhook(await request.json().catch(() => null));
  if (!enquiry) return json({ error: "Unexpected payload" }, 400);

  const email = enquiryEmail(enquiry, env);
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      // Resend's shared sender until the site has its own domain
      from: "Avishkar Creations <onboarding@resend.dev>",
      to: [env.ALERT_EMAIL],
      subject: email.subject,
      html: email.html,
      text: email.text,
      ...(enquiry.email ? { reply_to: enquiry.email } : {}),
    }),
  });
  if (!response.ok) {
    console.error(`Resend failed with HTTP ${response.status}: ${await response.text()}`);
    return json({ error: "Couldn't send the alert email" }, 502);
  }

  return json({ status: "sent" }, 200);
}

// ---------- Keep-alive ----------

async function keepAlive(env: Env): Promise<void> {
  const response = await fetch(`${env.SUPABASE_URL}/rest/v1/categories?select=id&limit=1`, {
    headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY },
  });
  if (!response.ok) throw new Error(`Keep-alive query failed with HTTP ${response.status}`);
  console.log("Keep-alive: Supabase responded OK");
}

const browserRoutes: Record<string, { method: string; handler: typeof handlePublish }> = {
  "/publish": { method: "POST", handler: handlePublish },
  "/account": { method: "DELETE", handler: handleDeleteAccount },
  "/suggest": { method: "POST", handler: handleSuggest },
};

export default {
  async fetch(request, env): Promise<Response> {
    const { pathname } = new URL(request.url);

    // Server-to-server: Supabase sends no Origin header, so this route is protected by its secret instead
    if (pathname === "/enquiry-alert") return handleEnquiryAlert(request, env);

    const route = browserRoutes[pathname];
    if (!route) return json({ error: "Not found" }, 404);

    const origin = request.headers.get("Origin");
    if (!isAllowedOrigin(origin, env)) return json({ error: "Origin not allowed" }, 403);
    const cors = corsHeaders(origin);

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (request.method !== route.method) return json({ error: "Method not allowed" }, 405, cors);

    return route.handler(request, env, cors);
  },

  async scheduled(_controller, env, ctx): Promise<void> {
    ctx.waitUntil(keepAlive(env));
  },
} satisfies ExportedHandler<Env>;
