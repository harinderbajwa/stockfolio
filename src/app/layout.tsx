import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Inter, Source_Serif_4 } from "next/font/google";
import { SiteHeader } from "@/components/site-header";
import { AUTO, THEME_COOKIE, validTheme } from "@/lib/themes";
import "./globals.css";

const inter = Inter({ variable: "--font-sans", subsets: ["latin"] });
const serif = Source_Serif_4({ variable: "--font-serif", subsets: ["latin"], weight: ["600"] });

export const metadata: Metadata = {
  title: { default: "Stockfolio", template: "%s · Stockfolio" },
  description: "Stock charts and technical analysis for members.",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const theme = validTheme((await cookies()).get(THEME_COOKIE)?.value);
  return (
    <html lang="en" className={`${inter.variable} ${serif.variable}`} data-theme={theme}>
      <body>
        <SiteHeader theme={theme ?? AUTO} />
        {children}
      </body>
    </html>
  );
}
