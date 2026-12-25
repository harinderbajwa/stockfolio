import { getAgreements } from "@/lib/agree";
import { requireAdmin } from "@/lib/auth";
import { PLACES } from "@/lib/terms";

// People choose their own name, so one that a spreadsheet would run as a formula is kept as text.
const cell = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replaceAll('"', '""')}"`;

/** The agreement records as a CSV file, for the owner. */
export async function GET() {
  await requireAdmin();
  const records = await getAgreements();
  if (!records) return new Response("Run the agreements migration in Supabase first.", { status: 404 });
  const lines = [
    ["Name", "Email", "Agreed at (UTC)", "Where", "Version", "Text", "Account id"],
    ...records.map((r) => [r.full_name ?? "", r.email, new Date(r.agreed_at).toISOString(), r.place ? PLACES[r.place] : "", r.version, r.wording, r.user_id]),
  ];
  return new Response("\uFEFF" + lines.map((l) => l.map(cell).join(",")).join("\r\n") + "\r\n", {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="stockfolio-agreements-${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "no-store" },
  });
}
