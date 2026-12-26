import "server-only";

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

// Encrypts what a broker gave us before it is saved. Tied to one member, so it is worthless in another one's row.

export function seal(text: string, key: Buffer, user: string): string {
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", key, iv).setAAD(Buffer.from(user));
  const body = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64");
}

/** The text, or null when it was sealed with another key, for another member, or changed. */
export function open(sealed: string, key: Buffer, user: string): string | null {
  const b = Buffer.from(sealed, "base64");
  try {
    const d = createDecipheriv("aes-256-gcm", key, b.subarray(0, 12)).setAAD(Buffer.from(user)).setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}
