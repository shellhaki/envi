"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Check, Copy, Plus, Server, Trash2 } from "lucide-react";
import { connect, deploy, phases, validate, type Person } from "@/lib/boxd";
import { DOCS_URL } from "@/lib/site";
import css from "./setup.module.css";

function CopyValue({ value, label }: { value: string; label: string }) {
  const [state, set] = useState("Copy");
  return (
    <button
      type="button"
      className="button ghost"
      aria-label={state + " " + label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          set("Copied");
        } catch {
          set("Copy failed");
        }
        setTimeout(() => set("Copy"), 2000);
      }}
    >
      <Copy />
      {state}
    </button>
  );
}

export default function Setup({ email }: { email: string }) {
  const [session, setSession] = useState<Awaited<ReturnType<typeof connect>>>();
  const [org, setOrg] = useState("");
  const [name, setName] = useState("");
  const [people, setPeople] = useState<Person[]>([{ email, role: "admin" }]);
  const [result, setResult] = useState<Awaited<ReturnType<typeof deploy>>>();
  const [phase, setPhase] = useState(-1);
  const [machine, setMachine] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const unsaved = !!result?.credentials.length || (busy && phase >= 0);
  useEffect(() => {
    if (!unsaved) return;
    function protect(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener("beforeunload", protect);
    return () => window.removeEventListener("beforeunload", protect);
  }, [unsaved]);
  function change(index: number, patch: Partial<Person>) {
    setPeople(people.map((p, i) => (i === index ? { ...p, ...patch } : p)));
  }
  async function submit(form: HTMLFormElement) {
    if (lock.current) return;
    const data = new FormData(form);
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      if (!session) {
        const connection = await connect(String(data.get("key")));
        setOrg(
          (connection.orgs.find((o) => o.isDefault) ?? connection.orgs[0]).id,
        );
        setSession(connection);
        return;
      }
      const password = String(data.get("password"));
      const issue = validate(name, password, people);
      if (issue) {
        setError(issue);
        return;
      }
      setPhase(0);
      const installed = await deploy(
        session.client,
        org,
        name,
        people,
        password,
        (step, vm) => {
          setPhase(step);
          if (vm) setMachine(vm);
        },
      );
      setResult(installed);
      setSession(undefined);
    } catch {
      setError(
        !session
          ? "Couldn’t connect. Check the Boxd key, its expiry and your network."
          : "The machine may still be running and incurring charges. Revoke the temporary API key in Boxd.",
      );
      setSession(undefined);
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }
  return (
    <main id="main-content" className={"product-page " + css.page + (email ? "" : " " + css.publicPage)}>
      <nav className={css.links} aria-label="Self-hosting">
        <a href={email ? "/dashboard" : "/"}>← {email ? "Dashboard" : "Envi"}</a>
        <a href={DOCS_URL + "/self-hosting#what-you-need"} target="_blank" rel="noreferrer">Manual setup ↗</a>
      </nav>
      <div className={css.intro}>
        <div className={css.brand}>
          <Server size={16} /> Envi / Boxd
        </div>
        <h1>
          {result
            ? "Your instance is ready"
            : phase >= 0
              ? error
                ? "Check your deployment"
                : "Installing Envi"
              : "Self-host on Boxd"}
        </h1>
        <p>
          {result
            ? "Sign in with the administrator password you chose."
            : error
              ? "Check Boxd for an existing machine before starting again."
              : phase >= 0
                ? "This can take several minutes. Keep the page open to receive your sign-in details."
                : email
                  ? "Create a new instance in your Boxd account. Your Cloud data stays in Envi Cloud."
                  : "Deploy with your Boxd account. No Envi Cloud login required."}
        </p>
      </div>
      {email && (
        <details className={css.transfer}>
          <summary>Move existing secrets to your server</summary>
          <p>After setup, create the matching project and environment on your server. On a trusted device, open Cloud → Secrets → Copy all. In the new instance, choose Add secrets → Paste secrets. Review the destination and keys before saving.</p>
          <p>The clipboard contains plaintext. Disable clipboard history and sync first, then clear it after pasting. Verify each environment before switching apps. Permissions and rotation settings must be recreated separately. Cloud originals remain in place.</p>
        </details>
      )}
      <div className={css.layout}>
        <div className={css.card}>
          {result ? (
            <>
              <h2>{machine}</h2>
              <p>Administrator · {people[0].email}</p>
              <a
                className="button primary"
                href={"https://" + result.web + "/auth"}
                target="_blank"
                rel="noreferrer"
              >
                Open dashboard <ArrowUpRight />
              </a>
              <div className={css.line}>
                <code>https://{result.api}</code>
                <CopyValue label="API URL" value={"https://" + result.api} />
              </div>
              {!!result.credentials.length && (
                <>
                  <h2>Team passwords</h2>
                  <p>
                    Copy these before leaving. Share each privately and ask
                    everyone to change their password after signing in.
                  </p>
                  {result.credentials.map((p) => (
                    <div key={p.email} className={css.line}>
                      <span>
                        {p.email} · {p.role}
                      </span>
                      <CopyValue
                        label={"password for " + p.email}
                        value={p.password}
                      />
                    </div>
                  ))}
                  <button
                    className="button secondary"
                    onClick={() => setResult({ ...result, credentials: [] })}
                  >
                    Clear passwords
                  </button>
                </>
              )}
              <p>
                Revoke the setup key in Boxd. Back up /opt/envi/.env,
                data/users.toml and the database securely.
              </p>
            </>
          ) : phase >= 0 ? (
            <div role="status">
              <h2>{machine || name}</h2>
              {phases.map((p, i) => (
                <div
                  className={css.step}
                  key={p}
                  aria-current={i === phase ? "step" : undefined}
                >
                  {i < phase ? (
                    <Check size={16} />
                  ) : (
                    String(i + 1).padStart(2, "0")
                  )}{" "}
                  {p}
                </div>
              ))}
              {error && (
                <>
                  <p>
                    On the machine, inspect{" "}
                    <code>sudo journalctl -u envi-install</code>. Remove an
                    unused machine from Boxd to stop charges.
                  </p>
                  <a href="https://app.boxd.sh" className="button secondary">
                    Open Boxd <ArrowUpRight />
                  </a>
                </>
              )}
            </div>
          ) : (
            <form
              key={session ? "setup" : "connect"}
              onSubmit={(e) => {
                e.preventDefault();
                void submit(e.currentTarget);
              }}
            >
              <fieldset disabled={busy}>
                {!session ? (
                  <>
                    <h2>Connect your Boxd account</h2>
                    <p>
                      Create a temporary member API key in{" "}
                      <a
                        href="https://app.boxd.sh"
                        target="_blank"
                        rel="noreferrer"
                      >
                        Boxd ↗
                      </a>{" "}
                      or use the Boxd CLI.
                    </p>
                    <div className={css.line}>
                      <code>
                        boxd auth keys create envi --expires-in-secs 3600
                      </code>
                      <CopyValue
                        label="CLI command"
                        value="boxd auth keys create envi --expires-in-secs 3600"
                      />
                    </div>
                    <label>
                      Boxd API key
                      <input
                        required
                        name="key"
                        type="password"
                        autoComplete="off"
                        placeholder="bxd_…"
                      />
                    </label>
                    <p>
                      Your browser sends this key directly to Boxd. It isn’t
                      saved by Envi. Revoke it after setup.
                    </p>
                    <button className="button primary">
                      {busy ? "Connecting…" : "Connect Boxd"}
                    </button>
                  </>
                ) : (
                  <>
                    <div className={css.line}>
                      <h2>Instance details</h2>
                      <button
                        type="button"
                        className="button ghost"
                        onClick={() => {
                          setSession(undefined);
                          setError("");
                        }}
                      >
                        Disconnect
                      </button>
                    </div>
                    <label>
                      Boxd organization
                      <select
                        value={org}
                        onChange={(e) => setOrg(e.target.value)}
                      >
                        {session.orgs.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.name} ({o.slug})
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Instance name
                      <input
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value.toLowerCase())}
                        placeholder="acme-envi"
                        maxLength={32}
                      />
                    </label>
                    <label>
                      Administrator email
                      <input
                        type="email"
                        required
                        value={people[0].email}
                        onChange={(e) => change(0, { email: e.target.value })}
                      />
                    </label>
                    <label>
                      Administrator password
                      <input
                        required
                        type="password"
                        name="password"
                        autoComplete="new-password"
                        minLength={12}
                        placeholder="At least 12 characters"
                      />
                    </label>
                    <h2>Team members</h2>
                    <p>
                      Accounts are created locally. You’ll receive passwords to
                      share privately. No email is sent.
                    </p>
                    {people.slice(1).map((p, j) => (
                      <div key={j} className={css.person}>
                        <input
                          aria-label={"Email " + (j + 1)}
                          required
                          type="email"
                          placeholder="name@company.com"
                          value={p.email}
                          onChange={(e) =>
                            change(j + 1, { email: e.target.value })
                          }
                        />
                        <select
                          aria-label={"Role " + (j + 1)}
                          value={p.role}
                          onChange={(e) =>
                            change(j + 1, {
                              role: e.target.value as Person["role"],
                            })
                          }
                        >
                          <option value="contributor">Contributor</option>
                          <option value="admin">Admin</option>
                        </select>
                        <button
                          type="button"
                          className="icon-btn"
                          aria-label={"Remove person " + (j + 1)}
                          onClick={() =>
                            setPeople(people.filter((_, i) => i !== j + 1))
                          }
                        >
                          <Trash2 />
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      className="button secondary"
                      onClick={() =>
                        setPeople([
                          ...people,
                          { email: "", role: "contributor" },
                        ])
                      }
                    >
                      <Plus />
                      Add person
                    </button>
                    <p>
                      Deploy creates one billable, always-on machine in the
                      selected organization with public HTTPS routes for Envi
                      and its API.
                    </p>
                    <button className="button primary">Deploy Envi</button>
                  </>
                )}
              </fieldset>
            </form>
          )}
          {error && <p role="alert">{error}</p>}
        </div>
        <aside className={css.card}>
          <h2>Machine</h2>
          {[
            "1 vCPU",
            "4 GiB memory",
            "100 GB disk",
            "PostgreSQL + Redis",
            "HTTPS",
          ].map((s) => (
            <div className={css.line} key={s}>
              <span>{s}</span>
              <Check size={15} />
            </div>
          ))}
          <p>
            Boxd bills your account directly. You manage updates, backups and
            machine access.
          </p>
          <a
            href="https://docs.boxd.sh/guides/resources"
            target="_blank"
            rel="noreferrer"
          >
            Resources and pricing ↗
          </a>
          <p>
            <a href="https://docs.envisecrets.com/self-hosting">
              Install on your own server ↗
            </a>
          </p>
        </aside>
      </div>
    </main>
  );
}
