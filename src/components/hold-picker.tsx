"use client";

import { useCallback, useState, useSyncExternalStore } from "react";
import { ROLES } from "@/lib/chart-rules/ladder";
import { HOLD } from "@/lib/chart-rules/plain";
import { asRole, DEFAULT_ROLE, type RoleId } from "@/lib/hold";
import { createClient } from "@/lib/supabase/client";

// "I plan to hold for", the same on every page. All the choices are always on show,
// and the answer is saved with the member's account.

/** The newest answer given in this tab. Pages kept by the browser can still carry an older one. */
let latest: { user: string; role: RoleId } | null = null;
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };

/** What someone used on Charts before the answer was saved with their account. */
function fromBrowser(): RoleId | null {
  try {
    return asRole(JSON.parse(localStorage.getItem("sf.ui") ?? "{}").role);
  } catch {
    return null;
  }
}

export type HoldPlan = {
  role: RoleId;
  /** False until the member has picked one themselves. */
  chosen: boolean;
  /** Saves a new answer; false when it could not be saved to the account. */
  save: (role: RoleId) => Promise<boolean>;
};

export function useHoldPlan(user: string, saved: RoleId | null): HoldPlan {
  const here = useSyncExternalStore(subscribe, () => (latest?.user === user ? latest.role : null), () => null);
  const old = useSyncExternalStore(subscribe, () => (saved ? null : fromBrowser()), () => null);
  const save = useCallback(async (role: RoleId) => {
    latest = { user, role };
    listeners.forEach((fn) => fn());
    try {
      const { error } = await createClient().auth.updateUser({ data: { hold_for: role } });
      return !error;
    } catch {
      return false;
    }
  }, [user]);
  return { role: here ?? saved ?? old ?? DEFAULT_ROLE, chosen: !!(here ?? saved), save };
}

/**
 * `viewing` is set when the page is showing one stock over another holding time for a moment;
 * `onBack` returns to the plan.
 */
export function HoldPicker({ plan, viewing, onBack }: { plan: HoldPlan; viewing?: RoleId; onBack?: () => void }) {
  const [failed, setFailed] = useState(false);
  const away = viewing && viewing !== plan.role ? viewing : null;

  function pick(role: RoleId) {
    setFailed(false);
    if (role !== plan.role || !plan.chosen) plan.save(role).then((ok) => setFailed(!ok));
    if (away) onBack?.();
  }

  return (
    <div className="holdpick">
      <span className="lab" id="hold-label">I plan to hold for</span>
      <div className="opts" role="group" aria-labelledby="hold-label">
        {ROLES.map((r) => (
          <button key={r.id} type="button" title={r.holds} aria-pressed={plan.role === r.id} onClick={() => pick(r.id as RoleId)}>
            {HOLD[r.id as RoleId]}
          </button>
        ))}
      </div>
      {away && (
        <span className="away" role="status">
          Showing <b>{HOLD[away].toLowerCase()}</b> for now. <button type="button" className="link" onClick={onBack}>Back to my plan</button>
        </span>
      )}
      {failed && <span className="away" role="alert">Kept for this visit only: it could not be saved.</span>}
    </div>
  );
}
