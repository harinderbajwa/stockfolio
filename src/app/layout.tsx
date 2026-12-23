import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Hanken_Grotesk, Unbounded } from "next/font/google";
import { SiteHeader } from "@/components/site-header";
import { AUTO, THEME_COOKIE, validTheme } from "@/lib/themes";
import "./globals.css";

// The same two typefaces on the home page and inside: a wide, light one for titles and big figures.
const text = Hanken_Grotesk({ variable: "--font-sans", subsets: ["latin"] });
const wide = Unbounded({ variable: "--font-wide", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Stockfolio", template: "%s · Stockfolio" },
  description: "Stock charts and technical analysis for members.",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const theme = validTheme((await cookies()).get(THEME_COOKIE)?.value);
  return (
    <html lang="en" className={`${text.variable} ${wide.variable}`} data-theme={theme}>
      <body>
        <SiteHeader theme={theme ?? AUTO} />
        {children}
        {/* Every page ends on the hills of the home page, in the colors of the theme. */}
        <div className="art hills ending" aria-hidden="true" />
      </body>
    </html>
  );
}
