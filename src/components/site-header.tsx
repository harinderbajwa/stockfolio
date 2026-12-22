import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { getFeatures } from "@/lib/features";
import { ThemePicker } from "@/components/theme-picker";
import { signOut } from "@/app/(auth)/actions";

export async function SiteHeader({ theme }: { theme: string }) {
  const user = await getCurrentUser();
  const { signups } = user ? { signups: false } : await getFeatures();
  return (
    <header className="topbar">
      <div className="wrap">
        <Link href={user ? "/charts" : "/"} className="brand">Stockfolio</Link>
        <nav aria-label="Main">
          <ThemePicker initial={theme} />
          {user ? (
            <>
              <Link href="/portfolio">Portfolio</Link>
              <Link href="/charts">Charts</Link>
              {user.role === "admin" && <Link href="/admin">Admin</Link>}
              <Link href="/account">Account</Link>
              <span className="who">{user.fullName || user.email}</span>
              <form action={signOut}>
                <button type="submit">Sign out</button>
              </form>
            </>
          ) : (
            <>
              <Link href="/login">Log in</Link>
              {signups && <Link href="/signup" className="btn primary">Create account</Link>}
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
