import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The alert an unsubscribe link points at, or null. The token is the only key needed. */
export async function alertByToken(token: string | null | undefined) {
  if (!token || !UUID.test(token)) return null;
  const { data } = await createAdminClient()
    .from("alerts")
    .select("id, symbol, role, enabled")
    .eq("unsubscribe_token", token)
    .maybeSingle();
  return data;
}

/** The price a member picked ("Help me decide") that an email link points at, or null. */
export async function priceAlertByToken(token: string | null | undefined) {
  if (!token || !UUID.test(token)) return null;
  const { data } = await createAdminClient().from("price_alerts").select("id, symbol, price").eq("unsubscribe_token", token).maybeSingle();
  return data;
}

/** Turns the alert off, or deletes the picked price. Returns its symbol, or null for an unknown link. */
export async function unsubscribe(token: string | null | undefined): Promise<string | null> {
  const a = await alertByToken(token);
  if (!a) {
    const p = await priceAlertByToken(token);
    if (!p) return null;
    await createAdminClient().from("price_alerts").delete().eq("id", p.id);
    return p.symbol;
  }
  await createAdminClient().from("alerts").update({ enabled: false }).eq("id", a.id);
  return a.symbol;
}
