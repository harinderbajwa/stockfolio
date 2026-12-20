import type { Metadata } from "next";
import { AcceptInvite } from "./accept-invite";

export const metadata: Metadata = { title: "Accept invite" };

export default function AcceptPage() {
  return (
    <main className="narrow">
      <h1>Welcome to Stockfolio</h1>
      <AcceptInvite />
    </main>
  );
}
