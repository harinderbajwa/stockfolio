import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { deleteVisitor, visitorByToken } from "@/lib/visitor/run";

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

/** The price a member picked that an email link points at, or null. */
export async function priceAlertByToken(token: string | null | undefined) {
  if (!token || !UUID.test(token)) return null;
  const { data } = await createAdminClient().from("price_alerts").select("id, symbol, price").eq("unsubscribe_token", token).maybeSingle();
  return data;
}

/** The "Buy in parts" plan that an email link points at, or null. */
export async function planByToken(token: string | null | undefined) {
  if (!token || !UUID.test(token)) return null;
  const { data } = await createAdminClient().from("buy_plans").select("id, symbol").eq("unsubscribe_token", token).maybeSingle();
  return data;
}

/** The weekly email that a link in it points at, or null. */
export async function weeklyByToken(token: string | null | undefined) {
  if (!token || !UUID.test(token)) return null;
  const { data } = await createAdminClient().from("weekly_emails").select("user_id, enabled").eq("unsubscribe_token", token).maybeSingle();
  return data;
}

/** The morning email about changes that a link in it points at, or null. */
export async function changesByToken(token: string | null | undefined) {
  if (!token || !UUID.test(token)) return null;
  const { data } = await createAdminClient().from("change_emails").select("user_id, enabled").eq("unsubscribe_token", token).maybeSingle();
  return data;
}

/** The plan a member wrote that an email link points at, or null. */
export async function memberPlanByToken(token: string | null | undefined) {
  if (!token || !UUID.test(token)) return null;
  const { data } = await createAdminClient().from("member_plans").select("symbol, emails").eq("unsubscribe_token", token).maybeSingle();
  return data;
}

/** What `unsubscribe` answers for the Sunday email for visitors, whose address is then gone. */
export const VISITOR = "Sunday email";

/** Turns the alert, the emails of a plan, the weekly or the morning email off, or deletes the picked price, the plan or a visitor’s address. Returns what was stopped, or null for an unknown link. */
export async function unsubscribe(token: string | null | undefined): Promise<string | null> {
  const a = await alertByToken(token);
  if (!a) {
    const p = await priceAlertByToken(token);
    if (p) {
      await createAdminClient().from("price_alerts").delete().eq("id", p.id);
      return p.symbol;
    }
    const plan = await planByToken(token);
    if (!plan) {
      const w = await weeklyByToken(token);
      if (!w) {
        const changes = await changesByToken(token);
        if (changes) {
          await createAdminClient().from("change_emails").update({ enabled: false }).eq("user_id", changes.user_id);
          return "morning email";
        }
        if (token && (await visitorByToken(token))) {
          await deleteVisitor(token);
          return VISITOR;
        }
        const own = await memberPlanByToken(token);
        if (own) await createAdminClient().from("member_plans").update({ emails: false }).eq("unsubscribe_token", token);
        return own?.symbol ?? null;
      }
      await createAdminClient().from("weekly_emails").update({ enabled: false }).eq("user_id", w.user_id);
      return "weekly email";
    }
    await createAdminClient().from("buy_plans").delete().eq("id", plan.id);
    return plan.symbol;
  }
  await createAdminClient().from("alerts").update({ enabled: false }).eq("id", a.id);
  return a.symbol;
}
