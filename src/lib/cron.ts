import "server-only";
import { timingSafeEqual } from "node:crypto";

/** True when a scheduled call carries `Authorization: Bearer <CRON_SECRET>`. */
export function cronAuthorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}
