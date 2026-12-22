// "I plan to hold for": one answer per member, kept with their account so every page and
// device goes by it. It stays put until they press Change.
import { roleById } from "@/lib/chart-rules/ladder";

export type RoleId = "day" | "short" | "medium" | "long";
export const DEFAULT_ROLE: RoleId = "medium";

export const asRole = (v: unknown): RoleId | null => (typeof v === "string" && Object.hasOwn(roleById, v) ? (v as RoleId) : null);
