import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { FundFile } from "@/lib/inside";

let file: Promise<FundFile> | null = null;
/** What funds hold, from their own reports to the SEC (data/fund-holdings.json). */
export const getFundFile = () => (file ??= readFile(path.join(process.cwd(), "data", "fund-holdings.json"), "utf8").then((t) => JSON.parse(t) as FundFile).catch((e) => { file = null; throw e; }));
