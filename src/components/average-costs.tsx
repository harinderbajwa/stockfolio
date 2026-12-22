"use client";

import { useState, useTransition } from "react";
import { enterAverages } from "@/app/account/connections";
import styles from "./robinhood-connections.module.css";

export type AverageCost = { account: string; symbol: string; shares: number; paid: number | null; /** false once the member entered Robinhood's figure */ estimated: boolean };

const usd = (v: number) => v.toLocaleString("en-US", { style: "currency", currency: "USD" });
const id = (a: AverageCost) => `${a.account}-${a.symbol}`;

/** Asks for Robinhood's average cost of each stock the member sold part of. */
export function AverageCosts({ list, accounts }: { list: AverageCost[]; accounts: { id: string; name: string }[] }) {
  const [busy, start] = useTransition();
  const [error, setError] = useState<{ text: string; at?: string } | null>(null);
  const open = list.filter((a) => a.estimated).length;
  const several = new Set(list.map((a) => a.account)).size > 1;
  const shown = (a: AverageCost) => (a.estimated || a.paid == null ? "" : a.paid.toFixed(2));

  function save(form: HTMLFormElement) {
    setError(null);
    const data = new FormData(form), entries: { account: string; symbol: string; paid: number | null }[] = [];
    for (const a of list) {
      const text = String(data.get(id(a)) ?? "").replace(/[$,\s]/g, "");
      if (text === shown(a)) continue;
      const paid = text === "" ? null : Number(text);
      if (paid != null && !(paid > 0 && paid < 1e7)) {
        setError({ text: `Enter a price for ${a.symbol}, such as 182.50.`, at: id(a) });
        form.querySelector<HTMLInputElement>(`[name="${id(a)}"]`)?.focus();
        return;
      }
      entries.push({ account: a.account, symbol: a.symbol, paid });
    }
    if (!entries.length) { setError({ text: "Enter at least one average first." }); return; }
    start(async () => {
      const r = await enterAverages(entries);
      if (r.error) setError({ text: r.error });
    });
  }

  return (
    <details id="averages" className={styles.averages} open={open > 0}>
      <summary>{open ? `Check the average cost of ${open} ${open === 1 ? "stock" : "stocks"}` : "Average costs you entered"}</summary>
      <p>
        You sold part of {list.length === 1 ? "this stock" : "these"}. Robinhood lets you pick which shares to sell, but its report does not say which, so our average can be off.
        Open the stock in Robinhood and copy <b>Your average cost</b>. If its share count differs from ours, upload a newer report first.
      </p>
      <form onSubmit={(e) => { e.preventDefault(); save(e.currentTarget); }}>
        <ul>
          {list.map((a) => (
            <li key={id(a)}>
              <label htmlFor={`avg-${id(a)}`}>
                <b>{a.symbol}</b>
                <small>
                  {a.shares.toLocaleString("en-US", { maximumFractionDigits: 6 })} shares{several && ` · ${accounts.find((x) => x.id === a.account)?.name ?? a.account}`}
                  {" · "}{!a.estimated ? "from Robinhood" : a.paid == null ? "price paid not known" : `our estimate ${usd(a.paid)}`}
                </small>
              </label>
              <span className={styles.money}>
                <span aria-hidden="true">$</span>
                <input id={`avg-${id(a)}`} name={id(a)} type="text" inputMode="decimal" autoComplete="off" defaultValue={shown(a)} aria-invalid={error?.at === id(a) || undefined} disabled={busy} />
              </span>
            </li>
          ))}
        </ul>
        <button type="submit" className="primary" disabled={busy}>{busy ? "Saving…" : "Save averages"}</button>
      </form>
      {error && <p className="notice error" role="alert">{error.text}</p>}
    </details>
  );
}
