"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

const PAGES = [
  { href: "/portfolio", name: "Portfolio", icon: <path d="M4 4h9v9H4zM16 4h4v9h-4zM4 16h4v4H4zM11 16h9v4h-9z" /> },
  { href: "/charts", name: "Charts", icon: <><path d="M3 17l5-5 3 3 6-8" /><circle cx="19" cy="5.5" r="2.4" /></> },
  { href: "/events", name: "Events", icon: <><path d="M4 6h16v14H4zM4 10.5h16M8.5 3.5V8M15.5 3.5V8" /><circle cx="15" cy="15.5" r="1.8" /></> },
  { href: "/find", name: "Find", icon: <><circle className="full" cx="10.5" cy="10.5" r="8.4" /><path d="M16.8 16.8L21.5 21.5" strokeWidth="2.6" /><path className="cut" d="M7 14v-3M10.5 14V8.8M14 14V6.4" /></> },
  { href: "/tip", name: "Tips", icon: <><path d="M4 5h16v11h-8l-4.5 4V16H4z" /><path d="M10 9a2 2 0 1 1 2.8 1.8c-.5.2-.8.5-.8 1.2M12 13.7v.1" /></> },
  { href: "/scorecard", name: "Score", icon: <><circle cx="12" cy="12" r="8.5" /><path d="M8 12.2l2.8 2.8L16 9.5" /></> },
  { href: "/account", name: "Account", icon: <><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7" /></> },
  { href: "/admin", name: "Admin", admin: true, icon: <path d="M4 7h9M19 7h1M4 17h1M11 17h9M16 4.5v5M8 14.5v5" /> },
];

type Part = { name: string; at: HTMLElement };

/**
 * The parts of the open page, for "on this page" under its name. A page marks each part with
 * data-part="Name"; parts come and go with the stock on screen, so the list follows the page.
 */
function useParts(path: string) {
  const [parts, setParts] = useState<Part[]>([]);
  const [now, setNow] = useState("");
  useEffect(() => {
    let frame = 0;
    const look = () => {
      frame = 0;
      const found = [...document.querySelectorAll<HTMLElement>("[data-part]")].filter((el) => el.getClientRects().length)
        .map((at) => ({ name: at.dataset.part!, at })).sort((a, b) => a.at.getBoundingClientRect().top - b.at.getBoundingClientRect().top);
      setParts((old) => (old.length === found.length && old.every((p, i) => p.at === found[i].at) ? old : found));
      // The last part that starts in the top third of the window is the one being read.
      const read = found.filter((p) => p.at.getBoundingClientRect().top < innerHeight / 3).at(-1) ?? found[0];
      const end = innerHeight + scrollY >= document.documentElement.scrollHeight - 4 && scrollY > 0;
      setNow((end ? found.at(-1) : read)?.name ?? "");
    };
    const soon = () => { frame ||= requestAnimationFrame(look); };
    const watch = new MutationObserver(soon);
    watch.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden"] });
    addEventListener("scroll", soon, { passive: true });
    addEventListener("resize", soon);
    soon();
    return () => { cancelAnimationFrame(frame); watch.disconnect(); removeEventListener("scroll", soon); removeEventListener("resize", soon); };
  }, [path]);
  return { parts, now };
}

export function SideMenu({ admin }: { admin: boolean }) {
  const path = usePathname();
  const { parts, now } = useParts(path);
  return (
    <nav aria-label="Main" className="menu">
      {PAGES.filter((p) => admin || !p.admin).map((p) => {
        const open = path === p.href || path.startsWith(p.href + "/");
        return (
          <div key={p.href}>
            <Link href={p.href} aria-current={path === p.href ? "page" : open ? "true" : undefined}>
              <svg viewBox="0 0 24 24" aria-hidden="true">{p.icon}</svg>
              <span>{p.name}</span>
            </Link>
            {open && parts.length > 1 && (
              <ul aria-label="On this page">
                {parts.map((x) => (
                  <li key={x.name}>
                    {/* Not links: on Charts the address after # is the stock. */}
                    <button type="button" aria-current={x.name === now ? "location" : undefined} onClick={() => x.at.scrollIntoView({ block: "start" })}>{x.name}</button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </nav>
  );
}
