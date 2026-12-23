import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import "./ella.css";

type Shift = {
  employee_id: string;
  job_id: string;
  work_date: string;
  start_time: string | null;
  end_time: string | null;
  notes: string | null;
};
type Entry = {
  id: string;
  at_time: string;
  actor_name: string | null;
  state: string;
  decided: string | null;
  changes: { before: Shift | null; after: Shift | null }[];
};
type Snapshot = {
  issued: string | null;
  revision: number;
  mode: string;
  last_seen: string | null;
  crew: Record<string, string>;
  jobs: Record<string, string>;
  events: Entry[];
};
const hex = (arr: Uint8Array) =>
  Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
const modes: Record<string, string> = {
  off: "Off",
  read: "Read only",
  review: "Review every change",
  write: "Read & write",
};
const date = (s: string) =>
  new Date(s).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
export function EllaIntegration() {
  const [data, set] = useState<Snapshot>();
  const [key, show] = useState("");
  const [error, warn] = useState("");
  const [busy, wait] = useState(false);
  const [page, go] = useState(0);
  const [open, toggle] = useState(false);
  useEffect(() => {
    if (!key) return;
    const timer = setTimeout(() => show(""), 120000);
    return () => clearTimeout(timer);
  }, [key]);
  async function run(
    action = "status",
    args: Record<string, unknown> = {},
    at = 0,
  ) {
    if (busy) return;
    if (
      action !== "status" &&
      !window.confirm(
        (
          {
            issue:
              "Generate a new key? This invalidates the previous key and pauses access.",
            revoke: "Revoke the key and disconnect Ella?",
            mode: "Set Ella to " + modes[String(args.mode)] + "?",
            approve: "Apply all the listed changes to the live schedule?",
            reject: "Reject this request?",
            undo: "Reverse this entry on the live schedule?",
          } as Record<string, string>
        )[action] +
          (["mode", "issue", "revoke"].includes(action)
            ? " Pending requests will be cancelled."
            : ""),
      )
    )
      return;
    wait(true);
    warn("");
    try {
      let token = "";
      if (action === "issue") {
        token = "hpella_" + hex(crypto.getRandomValues(new Uint8Array(32)));
        args.hash = hex(
          new Uint8Array(
            await crypto.subtle.digest(
              "SHA-256",
              new TextEncoder().encode(token),
            ),
          ),
        );
      }
      const { data: response, error } = await supabase.rpc("hp_ella_admin", {
        action,
        args: { ...args, revision: data?.revision, offset: at * 30 },
      });
      if (error) throw new Error(error.message);
      set(response as Snapshot);
      go(at);
      if (
        action === "issue" ||
        action === "revoke" ||
        response.issued !== data?.issued
      )
        show(token);
    } catch (e) {
      warn(e instanceof Error ? e.message : "Refresh and check access.");
    } finally {
      wait(false);
    }
  }
  function shift(label: string, a: Shift | null) {
    return a && data ? (
      <div className="ella-shift">
        <strong>
          {label} · {data.crew[a.employee_id] || a.employee_id}
        </strong>
        <br />
        {data.jobs[a.job_id] || a.job_id}
        <br />
        {a.work_date} · {a.start_time || "Unscheduled"}{" "}
        {a.end_time && " – " + a.end_time} ET
        {a.notes && <div style={{ whiteSpace: "pre-wrap" }}>{a.notes}</div>}
      </div>
    ) : null;
  }
  const btn = (label: string, action: string, id?: string, primary = false) => (
    <button
      type="button"
      disabled={busy}
      className={"btn btn-sm " + (primary ? "btn-primary" : "btn-secondary")}
      onClick={() => run(action, { id })}
    >
      {label}
    </button>
  );
  return (
    <section className="ella">
      <h3>Integrations</h3>
      <button
        type="button"
        aria-expanded={open}
        className="ella-head"
        onClick={() => {
          toggle(!open);
          show("");
          if (!open) void run();
        }}
      >
        <span>
          <strong>Ella</strong>
          <small>OpenClaw · Crew scheduling</small>
        </span>
        <span>{open ? "Close" : "Manage"}</span>
      </button>
      {open && (
        <div aria-busy={busy}>
          {error && (
            <p role="alert" style={{ color: "var(--danger)" }}>
              {error} {btn("Refresh", "status")}
            </p>
          )}
          {busy && <p role="status">Updating…</p>}
          {data && (
            <>
              <p className="muted">
                Active jobs, site addresses, crew names and assignments only.
                Last connected {data.last_seen ? date(data.last_seen) : "never"}
                .
              </p>
              <label>
                Access
                <select
                  disabled={busy || !data.issued}
                  value={data.mode}
                  onChange={(e) => run("mode", { mode: e.target.value })}
                >
                  {Object.entries(modes).map(([v, name]) => (
                    <option key={v} value={v}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <p className="muted">
                Read &amp; write allows single edits. Removals, batches,
                reassigned or acknowledged shifts and edits within a minute of
                an automatic change need approval.
              </p>
              <div className="ella-actions">
                {btn(
                  data.issued ? "Replace key" : "Generate key",
                  "issue",
                  undefined,
                  !data.issued,
                )}
                {data.issued && btn("Revoke key", "revoke")}
              </div>
              {key && (
                <div className="ella-key">
                  Copy now. This key disappears in two minutes. Paste only into
                  the local setup prompt.
                  <input
                    aria-label="One-time key"
                    readOnly
                    value={key}
                    onFocus={(e) => e.target.select()}
                  />
                  <div className="ella-actions">
                    <button
                      className="btn btn-primary btn-sm"
                      onClick={async (e) => {
                        const b = e.currentTarget;
                        try {
                          await navigator.clipboard.writeText(key);
                          b.textContent = "Copied";
                        } catch {
                          warn("Select and copy the key manually.");
                        }
                      }}
                    >
                      Copy key
                    </button>
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={() => show("")}
                    >
                      Hide
                    </button>
                  </div>
                </div>
              )}
              <div className="ella-actions">
                <h4 style={{ marginRight: "auto" }}>
                  Activity &amp; approvals
                </h4>
                {btn("Refresh", "status")}
              </div>
              <small>
                Pending requests expire after 24 hours. Refresh to see new
                requests. Undo checks for later edits.
              </small>
              {!data.events.length && <p>No activity yet.</p>}
              {data.events.map((e) => (
                <article key={e.id}>
                  <strong
                    style={{
                      color:
                        e.state === "pending" ? "var(--warn)" : "var(--ink)",
                    }}
                  >
                    {e.state.startsWith("undo ") ? "Reversed change" : e.state}
                  </strong>
                  <small>
                    {date(e.at_time)} · {e.actor_name || "Ella"}
                    {e.decided && " · Reviewed " + date(e.decided)}
                  </small>
                  {e.changes.map((c, i) => (
                    <div key={i}>
                      {shift("Before", c.before)}
                      {shift("After", c.after)}
                    </div>
                  ))}
                  <div className="ella-actions">
                    {e.state === "pending" && (
                      <>
                        {Date.now() - Date.parse(e.at_time) < 86400000
                          ? btn("Approve", "approve", e.id, true)
                          : "Expired"}
                        {btn("Reject", "reject", e.id)}
                      </>
                    )}
                    {e.state === "applied" && btn("Undo", "undo", e.id)}
                  </div>
                </article>
              ))}
              <div className="ella-actions">
                {page > 0 && (
                  <button
                    disabled={busy}
                    className="btn btn-secondary"
                    onClick={() => run("status", {}, page - 1)}
                  >
                    Newer
                  </button>
                )}
                {data.events.length === 30 && (
                  <button
                    disabled={busy}
                    className="btn btn-secondary"
                    onClick={() => run("status", {}, page + 1)}
                  >
                    Older
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
