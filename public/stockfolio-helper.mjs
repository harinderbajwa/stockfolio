#!/usr/bin/env node
// Stockfolio helper: brings your Robinhood holdings into Stockfolio, from your own computer.
//
// What it does: signs in to Robinhood in your browser, reads which accounts you have and which
// stocks are in them, and sends Stockfolio the ticker, number of shares and average price paid.
//
// What it never does: place, change or cancel an order (see READ_ONLY_TOOLS below, the only
// things it can ask Robinhood for), or send your Robinhood sign-in or account numbers anywhere.
// The sign-in is kept in a file only you can read, .stockfolio-helper.json in your home folder.
//
//   node stockfolio-helper.mjs <site> <code>   connect, using the code from your account page
//   node stockfolio-helper.mjs                 start it again later
//   node stockfolio-helper.mjs --once          update once and stop
//   node stockfolio-helper.mjs --remove        disconnect and delete the saved sign-in
//
// Needs Node.js 20 or newer. No other software.

import { spawn } from "node:child_process";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { chmodSync, existsSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/** The only Robinhood tools this program can use. Both just read. */
const READ_ONLY_TOOLS = ["get_accounts", "get_equity_positions"];

const ROBINHOOD = process.env.STOCKFOLIO_TEST_MCP || "https://agent.robinhood.com/mcp/trading"; // the override is for tests
const FILE = process.env.STOCKFOLIO_HELPER_FILE || join(homedir(), ".stockfolio-helper.json");
const CHECK_EVERY = 2 * 60_000;
const VERSION = "1.0.0";

/** A problem to show in plain words. `kind` is what Stockfolio is told about it, if anything. */
class Problem extends Error {
  constructor(message, kind) { super(message); this.kind = kind; }
}
const signInAgain = () => new Problem("Robinhood needs you to sign in again.", "sign_in");
const unreadable = (what) => new Problem(`Robinhood's answer was not in the form this helper knows (${what}). Nothing was changed on Stockfolio.`, "unreadable");

/* ---------- saved state ---------- */

const load = () => (existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : {});
function save(state) {
  // Written to a new private file first, so a crash cannot leave a broken or readable one.
  const tmp = `${FILE}.${process.pid}`;
  writeFileSync(tmp, JSON.stringify(state, null, 2), { mode: 0o600 });
  chmodSync(tmp, 0o600);
  renameSync(tmp, FILE);
}

/* ---------- small helpers ---------- */

const say = (s) => console.log(s);
const at = () => new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const get = (url, init = {}) => fetch(url, { redirect: "error", signal: AbortSignal.timeout(30_000), ...init });

/** Only talk to Robinhood's own addresses, whatever its answers say. */
function robinhoodUrl(u) {
  const url = new URL(u);
  const ok = process.env.STOCKFOLIO_TEST_MCP
    ? url.origin === new URL(ROBINHOOD).origin
    : url.protocol === "https:" && (url.hostname === "robinhood.com" || url.hostname.endsWith(".robinhood.com"));
  if (!ok) throw new Problem(`Refused to use ${url.host}, which is not Robinhood.`);
  return url.href;
}

function openBrowser(url) {
  const [cmd, args] = process.platform === "darwin" ? ["open", [url]]
    : process.platform === "win32" ? ["rundll32", ["url.dll,FileProtocolHandler", url]]
    : ["xdg-open", [url]];
  if (process.env.STOCKFOLIO_NO_BROWSER) return;
  spawn(cmd, args, { stdio: "ignore", detached: true }).on("error", () => {}).unref();
}

/* ---------- signing in to Robinhood (OAuth with PKCE, in the browser) ---------- */

async function discover() {
  const { origin, pathname } = new URL(ROBINHOOD);
  const read = async (u) => { const r = await get(robinhoodUrl(u)); if (!r.ok) throw new Problem(`Could not reach Robinhood's sign-in (HTTP ${r.status}).`); return r.json(); };
  const resource = await read(`${origin}/.well-known/oauth-protected-resource${pathname}`);
  const issuer = new URL(resource.authorization_servers?.[0] ?? ROBINHOOD);
  const meta = await read(`${issuer.origin}/.well-known/oauth-authorization-server${issuer.pathname === "/" ? "" : issuer.pathname}`);
  return {
    issuer: meta.issuer,
    authorize: robinhoodUrl(meta.authorization_endpoint),
    token: robinhoodUrl(meta.token_endpoint),
    register: robinhoodUrl(meta.registration_endpoint),
    scope: (resource.scopes_supported ?? meta.scopes_supported ?? []).join(" "),
    resource: resource.resource ?? ROBINHOOD,
  };
}

const page = (title, text) => `<!doctype html><meta charset="utf-8"><title>${title}</title><body style="font:18px/1.5 system-ui;max-width:32em;margin:15vh auto;padding:0 20px"><h1>${title}</h1><p>${text}</p>`;

async function signIn(state) {
  const auth = await discover();
  const verifier = randomBytes(48).toString("base64url"), nonce = randomBytes(24).toString("base64url");
  const server = createServer();
  await new Promise((ok, no) => server.once("error", no).listen(0, "127.0.0.1", ok)); // this computer only
  const redirect = `http://127.0.0.1:${server.address().port}/callback`;
  try {
    const reg = await get(auth.register, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({
        client_name: "Stockfolio helper", redirect_uris: [redirect], token_endpoint_auth_method: "none",
        grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], ...(auth.scope && { scope: auth.scope }),
      }),
    });
    if (!reg.ok) throw new Problem(`Robinhood did not accept the helper (HTTP ${reg.status}).`);
    const { client_id } = await reg.json();

    const ask = new URL(auth.authorize);
    for (const [k, v] of Object.entries({
      response_type: "code", client_id, redirect_uri: redirect, state: nonce, scope: auth.scope, resource: auth.resource,
      code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
    })) if (v) ask.searchParams.set(k, v);

    const answer = new Promise((ok, no) => {
      const late = setTimeout(() => no(new Problem("Nobody signed in within 10 minutes. Start the helper again when you are ready.")), 10 * 60_000);
      server.on("request", (req, res) => {
        const u = new URL(req.url, redirect), q = u.searchParams;
        if (u.pathname !== "/callback" || q.get("state") !== nonce) { res.writeHead(404).end(); return; }
        const good = q.get("code") && (!q.get("iss") || q.get("iss") === auth.issuer);
        res.writeHead(200, { "content-type": "text/html", connection: "close" });
        res.end(good ? page("You're signed in", "You can close this tab. The Stockfolio helper is doing the rest.") : page("Not signed in", "Robinhood did not approve the sign-in. Start the helper again to retry."));
        clearTimeout(late);
        if (good) ok(q.get("code")); else no(new Problem("Robinhood did not approve the sign-in."));
      });
    });
    say(`\nSign in to Robinhood in the browser window that opens. If none opens, go to:\n\n${ask.href}\n`);
    openBrowser(ask.href);
    const code = await answer;
    state.robinhood = { client_id, token_url: auth.token, resource: auth.resource };
    await tokens(state, { grant_type: "authorization_code", code, redirect_uri: redirect, code_verifier: verifier });
    say("Signed in to Robinhood.");
  } finally {
    server.close();
  }
}

async function tokens(state, fields) {
  const r = state.robinhood;
  const res = await get(robinhoodUrl(r.token_url), {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({ client_id: r.client_id, resource: r.resource, ...fields }),
  });
  if (res.status === 400 || res.status === 401) throw signInAgain();
  if (!res.ok) throw new Problem(`Robinhood is not answering (HTTP ${res.status}).`);
  const t = await res.json();
  if (!t.access_token) throw signInAgain();
  r.access_token = t.access_token;
  if (t.refresh_token) r.refresh_token = t.refresh_token;
  r.expires_at = Date.now() + (Number(t.expires_in) || 3600) * 1000;
  save(state); // before anything else: each refresh token works only once
}

async function refresh(state) {
  if (!state.robinhood?.refresh_token) throw signInAgain();
  await tokens(state, { grant_type: "refresh_token", refresh_token: state.robinhood.refresh_token });
}

/* ---------- reading from Robinhood (MCP over HTTP) ---------- */

/** The JSON-RPC answer to request `id`, from a JSON or event-stream response. */
export function rpcAnswer(type, body, id) {
  const messages = type.includes("text/event-stream")
    ? body.split(/\r?\n\r?\n/).map((e) => e.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trimStart()).join("\n")).filter(Boolean)
    : [body];
  for (const m of messages) {
    let j;
    try { j = JSON.parse(m); } catch { continue; }
    if (j.id === id) return j;
  }
  throw unreadable("no answer");
}

async function connect(state) {
  if (Date.now() > state.robinhood.expires_at - 60_000) await refresh(state);
  let n = 0, session = null, version = null;
  async function post(message, retry = true) {
    const res = await get(ROBINHOOD, {
      method: "POST",
      headers: {
        "content-type": "application/json", accept: "application/json, text/event-stream",
        authorization: `Bearer ${state.robinhood.access_token}`,
        ...(session && { "mcp-session-id": session }), ...(version && { "mcp-protocol-version": version }),
      },
      body: JSON.stringify({ jsonrpc: "2.0", ...message }),
    });
    if (res.status === 401 && retry) { await refresh(state); return post(message, false); }
    if (res.status === 401) throw signInAgain();
    if (!res.ok) throw new Problem(`Robinhood is not answering (HTTP ${res.status}).`);
    session = res.headers.get("mcp-session-id") ?? session;
    if (message.id == null) { await res.body?.cancel(); return null; }
    const a = rpcAnswer(res.headers.get("content-type") ?? "", await res.text(), message.id);
    if (a.error) throw new Problem(`Robinhood said: ${a.error.message}`, "unreadable");
    return a.result;
  }
  const hello = await post({ id: ++n, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "stockfolio-helper", version: VERSION } } });
  version = hello.protocolVersion;
  await post({ method: "notifications/initialized" });

  return async function call(name, args) {
    if (!READ_ONLY_TOOLS.includes(name)) throw new Error(`${name} is not a read-only tool.`);
    const r = await post({ id: ++n, method: "tools/call", params: { name, arguments: args } });
    const text = (r.content ?? []).filter((c) => c.type === "text").map((c) => c.text).join("");
    if (r.isError) throw new Problem(`Robinhood said: ${text.slice(0, 200)}`, "unreadable");
    if (r.structuredContent) return r.structuredContent;
    try { return JSON.parse(text); } catch { throw unreadable(name); }
  };
}

/** Finds the list inside an answer such as { data: { positions: [...] }, guide: "..." }. */
export function findList(answer, names) {
  let level = [answer];
  for (let depth = 0; depth < 4 && level.length; depth++) {
    for (const o of level) {
      if (Array.isArray(o)) return { list: o, next: null };
      for (const k of names) if (Array.isArray(o[k])) return { list: o[k], next: o.next_cursor ?? o.next ?? null };
    }
    level = level.flatMap((o) => Object.values(o)).filter((v) => v && typeof v === "object");
  }
  throw unreadable(names[0]);
}

async function readAll(call, tool, args, names) {
  const out = [];
  let cursor = null;
  for (let i = 0; i < 50; i++) {
    const { list, next } = findList(await call(tool, cursor ? { ...args, cursor } : args), names);
    out.push(...list);
    if (!next) return out;
    const c = /[?&]cursor=([^&]+)/.exec(next);
    const to = c ? decodeURIComponent(c[1]) : String(next);
    if (to === cursor) break;
    cursor = to;
  }
  throw unreadable(`${tool} pages`); // part of a portfolio would look like the rest was sold
}

const number = (v) => { const n = Number(v?.amount ?? v ?? NaN); return Number.isFinite(n) ? n : null; };

/** One Robinhood position as { symbol, shares, paid }, or null for a closed or short one. */
export function toHolding(p, withPaid) {
  const shares = p?.quantity === "" ? null : number(p?.quantity);
  if (typeof p?.symbol !== "string" || shares == null) throw unreadable("a position");
  if (shares <= 0 || /short/i.test(p.type ?? "")) return null;
  const paid = number(p.average_buy_price ?? p.average_cost ?? p.average_price);
  return { symbol: p.symbol, shares, paid: withPaid && paid > 0 ? paid : null };
}

/** Everything to send to Stockfolio. Account numbers are used here to ask Robinhood, and go no further. */
export async function readHoldings(call, { salt, off, withPaid }) {
  const found = await readAll(call, "get_accounts", {}, ["accounts", "results"]);
  if (!found.length) throw unreadable("no accounts");
  const accounts = [], holdings = [];
  for (const a of found) {
    const number = a?.account_number;
    if (typeof number !== "string" || !number) throw unreadable("an account");
    // Scrambled with a secret that stays on this computer, so it cannot be turned back.
    const id = createHmac("sha256", salt).update(number).digest("hex").slice(0, 32);
    const label = String(a.nickname || a.brokerage_account_type || a.account_type || a.type || "Account").split(number).join("").replaceAll("_", " ").trim();
    accounts.push({ id, name: label.charAt(0).toUpperCase() + label.slice(1) });
    if (off.includes(id)) continue;
    for (const p of await readAll(call, "get_equity_positions", { account_number: number }, ["positions", "equity_positions", "results"])) {
      const h = toHolding(p, withPaid);
      if (h) holdings.push({ account: id, ...h });
    }
  }
  return { accounts, holdings };
}

/* ---------- talking to Stockfolio ---------- */

async function stockfolio(state, method, body) {
  const res = await get(`${state.site}/api/helper/holdings`, {
    method, headers: { authorization: `Bearer ${state.token}`, "content-type": "application/json" }, body: body && JSON.stringify(body),
  });
  if (res.status === 401) {
    rmSync(FILE, { force: true });
    throw new Problem("Stockfolio says this helper was disconnected, so the saved Robinhood sign-in was deleted from this computer.", "gone");
  }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Problem(`Stockfolio said: ${j.error ?? `HTTP ${res.status}`}`);
  return j;
}

async function pair(site, code) {
  const url = new URL(site);
  if (url.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(url.hostname)) throw new Problem("The site address must start with https://");
  const res = await get(`${url.origin}/api/helper/pair`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code }) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Problem(j.error ?? `Could not connect to ${url.origin} (HTTP ${res.status}).`);
  const old = load();
  const state = { site: url.origin, token: j.token, salt: old.salt ?? randomBytes(32).toString("hex"), robinhood: old.robinhood };
  save(state);
  say(`Connected to ${url.host}.`);
  return state;
}

async function update(state, force) {
  const want = await stockfolio(state, "GET");
  if (!want.due && !force) return;
  let sent;
  try {
    sent = await readHoldings(await connect(state), { salt: state.salt, off: want.accounts_off, withPaid: want.import_paid });
  } catch (e) {
    if (e.kind === "sign_in" || e.kind === "unreadable") await stockfolio(state, "PUT", { problem: e.kind }).catch(() => {});
    throw e;
  }
  const { stocks } = await stockfolio(state, "PUT", sent);
  say(`${at()}  Sent ${stocks} ${stocks === 1 ? "stock" : "stocks"} from ${sent.accounts.length - want.accounts_off.length} of your ${sent.accounts.length} Robinhood account${sent.accounts.length === 1 ? "" : "s"}.`);
}

async function main(args) {
  if (args[0] === "--help" || args[0] === "-h") return say("Connect:     node stockfolio-helper.mjs <site> <code>\nStart again: node stockfolio-helper.mjs\nUpdate once: node stockfolio-helper.mjs --once\nDisconnect:  node stockfolio-helper.mjs --remove");
  if (args[0] === "--remove") {
    const state = load();
    if (state.token) await stockfolio(state, "DELETE").catch((e) => { if (e.kind !== "gone") throw e; });
    rmSync(FILE, { force: true });
    return say("Disconnected, and the saved sign-in was deleted from this computer.\nTo end the access at Robinhood too, remove Stockfolio helper from the connected agents in your Robinhood settings.");
  }
  const once = args.includes("--once"), rest = args.filter((a) => a !== "--once");
  const state = rest.length === 2 ? await pair(rest[0], rest[1]) : load();
  if (!state.token) throw new Problem("Not connected yet. Open your Stockfolio account page and choose Set up the helper.");

  if (!state.robinhood?.access_token) await signIn(state);
  try {
    await update(state, true);
  } catch (e) {
    if (e.kind !== "sign_in") throw e;
    await signIn(state);
    await update(state, true);
  }
  if (once) return;
  say("Keep this window open to stay up to date. Press Ctrl+C to stop.\n");
  for (;;) {
    await new Promise((r) => setTimeout(r, CHECK_EVERY));
    try {
      await update(state, false);
    } catch (e) {
      if (e.kind === "sign_in" || e.kind === "gone") throw e;
      say(`${at()}  ${e instanceof Problem ? e.message : "No connection."} Trying again in a few minutes.`);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(`\n${e instanceof Problem ? e.message : `Something went wrong: ${e.message}`}`);
    if (e.kind === "sign_in") console.error("Start the helper again to sign in: node stockfolio-helper.mjs");
    process.exitCode = 1;
  });
}
