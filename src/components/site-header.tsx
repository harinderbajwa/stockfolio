import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { getFeatures } from "@/lib/features";
import { hasKey } from "@/lib/research-ai/ask";
import { Guide, GuideButton } from "@/components/guide";
import { SideMenu } from "@/components/side-menu";
import { ThemePicker } from "@/components/theme-picker";
import { signOut } from "@/app/(auth)/actions";

/** Visitors get a bar on top. Members get a menu at the side, which on a phone is a bar at the bottom. */
export async function SiteHeader({ theme }: { theme: string }) {
  const user = await getCurrentUser();
  if (user) {
    const { compare, csv_import, price_levels, research_ai } = await getFeatures(), admin = user.role === "admin";
    return (
      <>
      <header className="side rail">
        <Link href="/charts" className="brand">Stockfolio</Link>
        <SideMenu admin={admin} />
        <div className="sidefoot">
          {user.agreed && <GuideButton />}
          <ThemePicker initial={theme} />
          <form action={signOut}>
            <button type="submit" title={`Signed in as ${user.email}`}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4H5v16h9M10 12h11M17 8l4 4-4 4" /></svg>
              <span>Sign out</span>
            </button>
          </form>
        </div>
      </header>
      {/* After they agreed, because the pages it goes through are closed until then. */}
      {user.agreed && <Guide kept={user.guide} offered={{ compare, csv_import, price_levels, research_ai: research_ai && hasKey(), admin }} />}
      </>
    );
  }
  const { signups } = await getFeatures();
  return (
    <header className="topbar">
      <div className="wrap">
        <Link href="/" className="brand">Stockfolio</Link>
        <nav aria-label="Main">
          <ThemePicker initial={theme} />
          <Link href="/login">Log in</Link>
          {signups && <Link href="/signup" className="btn primary">Create account</Link>}
        </nav>
      </div>
    </header>
  );
}
