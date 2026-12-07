/* Emails an invoice the browser has already rendered (row 238).

   The invoice HTML is built in the app from the same code that prints it, so
   what lands in the inbox is the sheet the yard would have handed over. This
   function only holds the Resend key, sends the message and stamps the order
   with when it went.

   Secrets (Supabase › Edge Functions › Secrets):
     RESEND_API_KEY   the key from resend.com
     INVOICE_FROM     the sender, on a domain verified in Resend, e.g.
                      "Surrey Hills Garden Supplies <accounts@example.com.au>"

   POST { orderId, to, subject, html, replyTo? } */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const key = Deno.env.get("RESEND_API_KEY");
  const from = Deno.env.get("INVOICE_FROM");
  if (!key || !from) {
    return json({ error: "Invoice email is not set up yet: RESEND_API_KEY and INVOICE_FROM need adding to the function's secrets." }, 503);
  }

  let p: any;
  try {
    p = await req.json();
  } catch {
    return json({ error: "Expected a JSON body." }, 400);
  }
  const orderId = String(p.orderId || "");
  const to = String(p.to || "").trim();
  const subject = String(p.subject || "").slice(0, 200);
  const html = String(p.html || "");
  if (!orderId || !to || !subject || !html) return json({ error: "orderId, to, subject and html are all needed." }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return json({ error: `"${to}" is not an email address.` }, 400);
  if (html.length > 400_000) return json({ error: "That invoice is too large to email." }, 413);

  const body: Record<string, unknown> = { from, to: [to], subject, html };
  if (p.replyTo && typeof p.replyTo === "string") body.reply_to = p.replyTo;

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) return json({ error: out?.message || `Resend answered ${res.status}.` }, 502);

  const sentAt = new Date().toISOString();
  const { error } = await admin.from("orders").update({ invoice_emailed_at: sentAt }).eq("id", orderId);
  if (error) return json({ error: `Sent, but could not record it on the order: ${error.message}`, id: out.id, sentAt }, 500);
  return json({ ok: true, id: out.id, sentAt });
});
