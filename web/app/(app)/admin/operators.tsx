"use client";
import { useConfirmation } from "@/components/confirmation";
import { useNotify } from "@/components/toast";
import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { Megaphone, Plus, Shield, Trash2, X } from "@/components/icons";

/*
  Who may act on the instance.

  Two roles, and the difference is deliberately visible here rather than
  explained in a tooltip: an admin can do everything including appointing
  people, an announcer can only write to customers.
*/

export type Operator = {
  id: string; email: string; name: string; role: string; from_env: boolean;
};

export default function Operators({ operators, currentEmail }: { operators: Operator[]; currentEmail?: string }) {
  const selfEmail = (currentEmail ?? "").trim().toLowerCase();
  const adminCount = operators.filter((o) => o.role === "admin").length;
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const ask = useConfirmation();
  const notify = useNotify();

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    const response = await fetch("/api/envi/admin/operators", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: form.get("email"),
        name: form.get("name"),
        role: form.get("role"),
      }),
    }).catch(() => null);
    setBusy(false);
    if (!response?.ok) {
      setError((await response?.json().catch(() => ({})))?.error ?? "Could not add that person.");
      return;
    }
    setOpen(false);
    router.refresh();
  }

  async function remove(operator: Operator) {
    if (!await ask({
      title: `Remove ${operator.name} as an operator?`,
      description: `${operator.email} will lose access to instance administration.`,
      action: "Remove operator",
    })) return;
    setDeletingId(operator.id);
    const response = await fetch(`/api/envi/admin/operators/${operator.id}`, { method: "DELETE" }).catch(() => null);
    setDeletingId(null);
    if (!response?.ok) {
      notify("Could not remove that operator. Try again.", "error");
      return;
    }
    router.refresh();
  }

  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Who can act on this instance</h2>
        <button className="button primary" aria-expanded={open} aria-controls="operator-form" onClick={() => setOpen((v) => !v)}>
          {open ? <X /> : <Plus />}{open ? "Cancel" : "Add operator"}
        </button>
      </div>

      {open && (
        <form id="operator-form" className="admin-operator-form" onSubmit={add}>
          <label>
            <span>Name</span>
            <input name="name" placeholder="Ada Lovelace" required autoFocus />
          </label>
          <label>
            <span>Email</span>
            <input name="email" type="email" placeholder="ada@example.com" required />
          </label>
          <label>
            <span>Role</span>
            <select name="role" defaultValue="announcer">
              <option value="announcer">Announcer — can only announce</option>
              <option value="admin">Admin — everything, including this list</option>
            </select>
          </label>
          {error && <p role="alert" className="form-error admin-operator-wide">{error}</p>}
          <button className="button primary" disabled={busy}>{busy ? "Adding…" : "Add"}</button>
        </form>
      )}


      {operators.length ? (
        <table className="data-table admin-operator-table">
          <thead className="thead"><tr><th scope="col">Person</th><th scope="col">Role</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>
            {operators.map((o) => {
              const isSelf = selfEmail !== "" && o.email.trim().toLowerCase() === selfEmail;
              const isLastAdmin = o.role === "admin" && adminCount <= 1;
              return (
              <tr className="trow" key={o.id || o.email}>
                <td>
                  <strong>{o.name}</strong>
                  <small className="admin-dim"> {o.email}</small>
                </td>
                <td>
                  <span className={"admin-role " + o.role}>
                    {o.role === "admin" ? <Shield /> : <Megaphone />}
                    {o.role}
                  </span>
                  {isLastAdmin && <>{" "}<span className="badge">last admin</span></>}
                </td>
                {/* An ENVI_ADMINS entry has no row to delete: the only way to
                    revoke one is to change the environment and redeploy. */}
                <td>
                  {o.from_env ? (
                    <><span className="badge">env</span><span className="sr-only">Set in ENVI_ADMINS; change the environment to revoke</span></>
                  ) : isSelf ? (
                    <><span className="badge">you</span><span className="sr-only">This is you. You cannot remove yourself.</span></>
                  ) : isLastAdmin ? (
                    <span className="sr-only">The last admin cannot be removed</span>
                  ) : (
                    <button className="icon-btn danger" title="Remove" aria-label={`Remove ${o.name}`}
                            disabled={deletingId === o.id} onClick={() => remove(o)}><Trash2 /></button>
                  )}
                </td>
              </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <p className="admin-foot">No operators yet. Add one above.</p>
      )}
    </section>
  );
}
