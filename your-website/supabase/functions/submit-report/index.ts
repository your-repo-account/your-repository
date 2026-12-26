import { createClient } from "jsr:@supabase/supabase-js@2";

const ORIGINS = [
  "https://lancasterpa.events",
  "http://localhost:3000",
  "http://127.0.0.1:5500",
];
const cors = (req: Request) => ({
  "Access-Control-Allow-Origin": ORIGINS.includes(req.headers.get("origin") ?? "")
    ? req.headers.get("origin")!
    : ORIGINS[0],
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
});

Deno.serve(async (req) => {
  const headers = { ...cors(req), "Content-Type": "application/json" };
  const reply = (body: object, status = 200) =>
    new Response(JSON.stringify(body), { status, headers });
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  try {
    const { target_type, target_id, reason, token } = await req.json();
    const text = String(reason ?? "").trim();
    if (!["event", "place", "host"].includes(target_type) ||
        !/^[0-9a-f-]{36}$/i.test(target_id ?? "")) {
      return reply({ error: "Bad request" }, 400);
    }
    if (!text || text.length > 1000) {
      return reply({ error: "Reason must be 1 to 1000 characters." }, 400);
    }
    const check = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: new URLSearchParams({
        secret: Deno.env.get("TURNSTILE_SECRET")!,
        response: String(token ?? ""),
      }),
    });
    if (!(await check.json()).success) {
      return reply({ error: "Captcha failed. Try again." }, 400);
    }
    const db = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );
    const { data: item } = await db.from(target_type + "s").select("title").eq("id", target_id).maybeSingle();
    if (!item) return reply({ error: "That item no longer exists." }, 404);
    const { error } = await db.from("reports").insert({ target_type, target_id, reason: text });
    if (error) throw error;
    try {
      await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${Deno.env.get("RESEND_API_KEY")}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: "lancasterpa.events <onboarding@resend.dev>",
          to: [Deno.env.get("REPORT_TO")],
          subject: `Report: ${target_type} "${item.title}"`,
          text: `${target_type}: ${item.title}\nid: ${target_id}\n\nReason:\n${text}`,
        }),
      });
    } catch (_) {
      // The report is already saved if email delivery fails.
    }
    return reply({ ok: true });
  } catch (error) {
    return reply({ error: String((error as Error).message ?? error) }, 500);
  }
});
