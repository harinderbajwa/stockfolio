"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { uploadTrades } from "@/app/account/connections";
import { ACCOUNTS, batches, ownedFrom, parseReport, type Report } from "@/lib/brokers/trades";
import styles from "./robinhood-connections.module.css";

export const longDay = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
const many = (n: number, one: string) => `${n.toLocaleString()} ${n === 1 ? one : `${one}s`}`;

/** Reads Robinhood's report in the browser, shows what is in it, and sends only the stock trades and the share counts from dividends. */
export function TradesUpload({ again, gaps: missing }: { again: boolean; gaps: boolean }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [open, setOpen] = useState(!again);
  const [report, setReport] = useState<Report | null>(null);
  const [account, setAccount] = useState("individual");
  const [error, setError] = useState("");
  const [picker, setPicker] = useState(0); // a new key empties the file box

  async function read(file: File | undefined) {
    setError("");
    setReport(null);
    if (!file) return;
    try {
      if (file.size > 20_000_000) throw new Error("This file is too big to be an account activity report.");
      setReport(parseReport(await file.text()));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read this file.");
    }
  }

  function save(r: Report) {
    setError("");
    start(async () => {
      const parts = batches(r);
      for (const [i, p] of parts.entries()) {
        const done = await uploadTrades(account, p.from, p.to, p.rows, i === parts.length - 1);
        if (done.error) { setError(done.error); return; }
      }
      setReport(null);
      setPicker((n) => n + 1);
      setOpen(false);
      router.push("/portfolio");
    });
  }

  if (!open) return <div className={styles.buttons}><button type="button" onClick={() => setOpen(true)}>Upload another report</button></div>;

  // Judged on this file alone; trades uploaded before may fill the gap.
  const gaps = report ? ownedFrom(report.trades).check.length : 0;
  const count = (k: string) => report!.trades.filter((t) => t.kind === k).length;
  return (
    <>
      <ol className={styles.steps}>
        <li>
          In Robinhood, open <b>Reports and statements</b>, then <b>Reports</b>, then <b>Generate new report</b>. In the app it is under Account, in the menu.{" "}
          <a href="https://robinhood.com/us/en/support/articles/reports-and-statements/" target="_blank" rel="noreferrer">Robinhood&apos;s guide</a>
        </li>
        <li>{again && !missing ? "Start it on or before the last trade you uploaded. Trades you already have are not counted twice." : "Start it from the day you opened the account, so we can see your first buys."}{again && missing ? " Trades you already have are not counted twice." : ""} Robinhood usually takes about 2 hours to make it.</li>
        <li>Download the CSV file and choose it here.</li>
      </ol>
      <div className={styles.upload}>
        <label>
          Which account is it for?
          <select value={account} onChange={(e) => setAccount(e.target.value)}>
            {Object.entries(ACCOUNTS).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <label>
          Report file
          <input key={picker} type="file" accept=".csv,text/csv" disabled={busy} onChange={(e) => read(e.target.files?.[0])} />
        </label>
      </div>
      {report && (
        <div className="notice" role="status">
          <p>
            Found <b>{many(count("buy"), "buy")}</b> and <b>{many(count("sell"), "sell")}</b> in {many(new Set(report.trades.map((t) => t.symbol)).size, "stock")},
            from {longDay(report.from)} to {longDay(report.to)}.
          </p>
          {gaps > 0 && (
            <p>
              <b>{gaps === 1 ? "One stock does" : `${gaps} stocks do`} not add up,</b> because this report starts after you first bought {gaps === 1 ? "it" : "them"}.
              {" "}{gaps === 1 ? "It" : "They"} will be left out until you also upload the earlier trades. A report from the day you opened the account fixes this.
            </p>
          )}
          {report.skipped > 0 && <p className="muted">{many(report.skipped, "other row")}, such as bank transfers and options, will not be sent.</p>}
          <button type="button" className="primary" disabled={busy} onClick={() => save(report)}>{busy ? "Saving…" : `Save to ${ACCOUNTS[account]}`}</button>
        </div>
      )}
      {error && <p className="notice error" role="alert">{error}</p>}
    </>
  );
}
