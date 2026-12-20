"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ChevronRight, FileText, KeyRound, LockKeyhole, Plus, Search } from "@/components/icons";
import Sheet from "@/components/sheet";
import { api } from "@/lib/api";
import PersonalItem from "./personal-item";
import { personalItemsUrl, type Kind, type PersonalItems, type PersonalSummary } from "./personal-data";
import "./personal.css";

const filters = [
  { id: "all", label: "All items" },
  { id: "login", label: "Logins" },
  { id: "note", label: "Notes" },
] as const;

export default function PersonalVault() {
  const [records, setRecords] = useState<PersonalItems>();
  const [error, setError] = useState<{ message: string; signedOut?: boolean }>();
  const [attempt, retry] = useState(0);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Kind | "all">("all");
  const [selected, setSelected] = useState<string>();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const saving = useRef(false);
  const itemsHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    api<PersonalItems>(personalItemsUrl, { signal: controller.signal, cache: "no-store" })
      .then(data => { if (!controller.signal.aborted) setRecords(data); })
      .catch((failure: Error & { status?: number }) => {
        if (!controller.signal.aborted) setError({
          message: failure.status === 401 ? "Sign in to open your private vault." : "Could not load your vault.",
          signedOut: failure.status === 401,
        });
      });
    return () => controller.abort();
  }, [attempt]);

  const item = records?.items.find(candidate => candidate.id === selected);
  const term = query.trim().toLowerCase();
  const visible = records?.items.filter(candidate => (filter === "all" || candidate.kind === filter) &&
    `${candidate.title} ${candidate.subtitle}`.toLowerCase().includes(term)) ?? [];
  const choices = records?.catalog.filter(sample => !records.items.some(candidate => candidate.sample_key === sample.key)) ?? [];

  function backToItems() {
    setSelected(undefined);
    requestAnimationFrame(() => itemsHeading.current?.focus());
  }

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setFormError("");
    const sample_key = new FormData(event.currentTarget).get("sample");
    try {
      const saved = await api<PersonalSummary>(personalItemsUrl, { method: "POST", body: JSON.stringify({ sample_key }) });
      setRecords(previous => previous && { ...previous, items: [saved, ...previous.items.filter(item => item.id !== saved.id)] });
      setFilter("all");
      setQuery("");
      setSelected(saved.id);
      setOpen(false);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Could not add the sample.");
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return <div className="vp">
    <div className="vw-page-head vp-page-head">
      <div>
        <h1>My Vault</h1>
        <p className="vw-description"><LockKeyhole aria-hidden="true" /> Private to you <span aria-hidden="true">·</span> Sample data</p>
      </div>
      {records && choices.length > 0 && <button type="button" className="button accent" onClick={() => { setFormError(""); setOpen(true); }}>
        <Plus aria-hidden="true" />Add sample
      </button>}
    </div>
    {!records ? error ? <>
      <div className="vw-empty vw-state-panel">
      <h2>{error.signedOut ? "Sign in to continue" : "Couldn't load your vault"}</h2>
      <p role="alert">{error.message}</p>
      {error.signedOut
        ? <a className="button accent" href="/auth?next=%2Fvault%2Fapp%3Fworkspace%3Dpersonal">Sign in to Envi</a>
        : <button type="button" className="button secondary" onClick={() => { setError(undefined); retry(n => n + 1); }}>Try again</button>}
      </div>
    </> : <div className="vw-empty vw-state-panel"><h2>Opening your vault</h2><p role="status">One moment…</p></div> :
      <div className="vw-panel vp-browser" data-detail={Boolean(item)}>
        <section className="vp-list" aria-labelledby="vp-items">
          <div className="vp-list-tools">
            <h2 id="vp-items" ref={itemsHeading} tabIndex={-1}>Items</h2>
            <div className="vw-search vp-search">
              <Search aria-hidden="true" />
              <input type="search" aria-label="Search My Vault" placeholder="Search My Vault" value={query} onChange={event => setQuery(event.target.value)} />
            </div>
            <div className="vp-filters" role="group" aria-label="Item types">
              {filters.map(option => <button key={option.id} type="button" className="button ghost" aria-pressed={filter === option.id}
                onClick={() => setFilter(option.id)}>{option.label}</button>)}
            </div>
          </div>
          {visible.length ? <ul className="vp-items">
            {visible.map(candidate => {
              const Icon = candidate.kind === "login" ? KeyRound : FileText;
              return <li key={candidate.id}>
                <button type="button" className="vp-item-row" aria-pressed={candidate.id === selected} onClick={() => setSelected(candidate.id)}>
                  <span className="vp-type-icon"><Icon aria-hidden="true" /></span>
                  <span><strong>{candidate.title}</strong><small>{candidate.subtitle}</small></span>
                  <ChevronRight aria-hidden="true" />
                </button>
              </li>;
            })}
          </ul> : <div className="vw-empty">
            <h2>{records.items.length ? "No matching items" : "My Vault is empty"}</h2>
            <p>{records.items.length ? "Try a different search or item type." : "Add a fictional login or note to try the vault."}</p>
          </div>}
        </section>
        {item ? <PersonalItem key={item.id} item={item} onBack={backToItems} onRemove={id => {
          setRecords(previous => previous && { ...previous, items: previous.items.filter(candidate => candidate.id !== id) });
          backToItems();
        }} /> : <div className="vp-idle"><LockKeyhole aria-hidden="true" /><p>Select an item to view its details.</p></div>}
      </div>}
    {open && <Sheet title="Add a sample item" sub="Choose a fictional login or note. It will only appear in your Personal vault." busy={busy} onClose={() => setOpen(false)}>
      <form onSubmit={add} className="vw-editor">
        <div><label htmlFor="vp-sample">Sample item</label>
          <select id="vp-sample" name="sample" defaultValue="" required autoFocus>
            <option value="" disabled>Choose a sample</option>
            {(["login", "note"] as const).map(kind => choices.some(choice => choice.kind === kind) && <optgroup key={kind} label={kind === "login" ? "Logins" : "Notes"}>
              {choices.filter(choice => choice.kind === kind).map(choice => <option key={choice.key} value={choice.key}>{choice.title}</option>)}
            </optgroup>)}
          </select>
        </div>
        {formError && <p className="form-error" role="alert">{formError}</p>}
        <button type="submit" className="button accent" disabled={busy}>{busy ? "Adding…" : "Add to My Vault"}</button>
      </form>
    </Sheet>}
  </div>;
}
