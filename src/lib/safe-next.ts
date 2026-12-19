/** Only allow redirects to pages on this site. */
export function safeNext(value: string | null | undefined, fallback = "/charts") {
  return value && value.startsWith("/") && !value.startsWith("//") && !value.startsWith("/\\") ? value : fallback;
}
