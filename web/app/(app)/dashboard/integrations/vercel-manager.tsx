"use client";

import FormDialog from "@/components/form-dialog";

import { useState, useEffect } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  AlertCircle,
  Clock3,
  ArrowUpRight,
  Plus,
  ArrowRight,
  History,
  ChevronDown,
} from "lucide-react";
import { useConfirmation } from "@/components/confirmation";
import { useNotify } from "@/components/toast";
import Select from "@/components/select";
import { relativeTime } from "@/lib/utils";
import { Review, post, type Option } from "./vercel-review";

export type NamedItem = { id: string; name: string };
export type Mapping = {
  id: string;
  org_id: string;
  installation: string;
  enabled: boolean;
  redeploy: boolean;
  target: "production" | "preview" | "development";
  environment_id: string;
  project_id: string;
  project: string;
  synced_at: string | null;
  deployment_id: string | null;
  error: string | null;
  pending: boolean;
  alternatives: NamedItem[];
  conflict_key: string | null;
  team_slug: string | null;
  environment: string;
  secret_count: number;
  history: { occurred_at: string; result: string; detail: string }[];
};
export default function Manager({ links, refresh }: { links: Mapping[]; refresh: () => Promise<void> }) {
  const projects = [...new Map(links.map((m) => [m.project_id, m])).values()];
  const [project, setProject] = useState(projects[0].project_id);
  const current = projects.find((p) => p.project_id === project) ?? projects[0];
  const environments = links.filter((m) => m.project_id === current.project_id);
  const preferred = (items: Mapping[]) =>
    items.find((m) => m.error) ?? items.find((m) => m.enabled) ?? items[0];
  const [target, setTarget] = useState(preferred(environments).target);
  const active = environments.find((m) => m.target === target) ?? environments[0];
  const siblings = projects.filter((p) => p.installation === current.installation);
  const team = current.team_slug || "Vercel";
  const ask = useConfirmation();
  const notify = useNotify();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [discovery, setDiscovery] = useState<{ id: string; projects: Option[]; error?: string }>();
  const [review, setReview] = useState<{ mapping?: string; environment?: string; items: Option[] }>();
  const [settings, setSettings] = useState("");
  const [source, setSource] = useState("");
  const [deploy, setDeploy] = useState(false);
  const [reload, setReload] = useState(0);
  const installation = current.installation;
  useEffect(() => {
    const controller = new AbortController();
    post<{ projects: Option[] }>({ action: "discover", installation }, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setDiscovery({ id: installation, projects: data.projects });
      })
      .catch((e) => {
        if (!controller.signal.aborted) setDiscovery({ id: installation, projects: [], error: e.message });
      });
    return () => controller.abort();
  }, [installation, reload]);
  const found = discovery?.id === installation ? discovery : null;
  async function run(body: object, message: string) {
    setBusy(true);
    setError("");
    try {
      await post(body);
      await refresh();
      setSource("");
      setSettings("");
      notify(message);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Check your connection and retry.");
    } finally {
      setBusy(false);
    }
  }
  async function variables() {
    setBusy(true);
    setError("");
    try {
      const { variables } = await post<{ variables: { key: string; reason: string | null }[] }>({
        action: "inventory",
        mapping: active.id,
      });
      setReview({
        mapping: active.id,
        environment: active.environment_id,
        items: variables.map((v) => ({ id: v.key, name: v.key, reason: v.reason })),
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load variables.");
    } finally {
      setBusy(false);
    }
  }
  const status = active.error
    ? "Needs review"
    : !active.enabled
      ? "Sync off"
      : active.pending
        ? "Queued"
        : "Synced";
  const name = active.target[0].toUpperCase() + active.target.slice(1);
  return (
    <div className="vi">
      <div className="vi-line">
        <div className="vi-picker">
          Linked project ({projects.length})
          <Select
            disabled={busy}
            ariaLabel="Linked project"
            value={current.project_id}
            options={projects.map((p) => ({
              value: p.project_id,
              label: [p.team_slug, p.project].filter(Boolean).join(" / "),
            }))}
            onChange={(v) => {
              setProject(v);
              setTarget(preferred(links.filter((m) => m.project_id === v)).target);
              setError("");
            }}
          />
        </div>
        <button
          type="button"
          className="button secondary"
          disabled={busy || !found}
          onClick={() => {
            if (found?.error) {
              setDiscovery(undefined);
              setReload((x) => x + 1);
            } else if (found) setReview({ items: found.projects });
          }}
        >
          {found && !found.error && <Plus size={15} />}
          {!found
            ? "Checking projects…"
            : found.error
              ? "Check again"
              : found.projects.length
                ? "Add projects (" + found.projects.length + ")"
                : "Add projects"}
        </button>
      </div>
      {found?.error && <p role="status">{found.error}</p>}
      <div className="vi-targets" role="group" aria-label="Vercel environment">
        {environments.map((m) => (
          <button
            key={m.id}
            disabled={busy}
            aria-pressed={active.id === m.id}
            onClick={() => {
              setTarget(m.target);
              setError("");
            }}
          >
            {m.target[0].toUpperCase() + m.target.slice(1)}
            {m.error ? (
              <AlertCircle size={14} aria-label="Needs review" />
            ) : m.enabled && m.pending ? (
              <Clock3 size={14} aria-label="Queued" />
            ) : m.enabled ? (
              <CheckCircle2 size={14} aria-label="Sync enabled" />
            ) : null}
          </button>
        ))}
      </div>
      <section className="vi-summary" aria-label={name + " sync"}>
      <div className="vi-line">
        <div className="vi-path">
          <Link href={`/dashboard/secrets?project=${active.project_id}&environment=${active.environment_id}`}>
            {active.environment} · {active.secret_count} {active.secret_count === 1 ? "secret" : "secrets"}
            <ArrowUpRight size={14} />
          </Link>
          <ArrowRight size={16} aria-hidden="true" />
          Vercel / {name}
        </div>
        <span className="vi-state" data-state={status} role="status">
          {active.error ? (
            <AlertCircle size={15} />
          ) : active.enabled && !active.pending ? (
            <CheckCircle2 size={15} />
          ) : active.enabled ? (
            <Clock3 size={15} />
          ) : null}
          {status}
        </span>
      </div>
      <p>
        {active.synced_at ? <time dateTime={active.synced_at} title={new Date(active.synced_at).toLocaleString()}>
          Last sync {relativeTime(active.synced_at)}
        </time> : "No sync yet"}
        {active.target !== "development" &&
          active.enabled &&
          " · Auto-redeploy " + (active.redeploy ? "on" : "off")}
      </p>
      {active.error && <p role="alert">{active.error}</p>}
      {error && !settings && !source && <p role="alert">{error}</p>}
      <div className="vi-actions">
        <button
          disabled={busy}
          className={"button " + (active.enabled ? "secondary" : "accent")}
          onClick={() => {
            setDeploy(active.redeploy);
            setError("");
            setSettings(active.id);
          }}
        >
          {active.enabled ? "Sync settings" : "Enable sync"}
        </button>
        <button disabled={busy} className="button secondary" onClick={variables}>
          Import variables
        </button>
        {!!active.alternatives?.length && (
          <button
            className="button ghost"
            disabled={busy}
            onClick={() => {
              setError("");
              setSource(active.environment_id);
            }}
          >
            Change source
          </button>
        )}
        {active.enabled && active.conflict_key ? (
          <button
            className="button secondary"
            disabled={busy}
            onClick={async () => {
              if (
                await ask({
                  title: "Use Envi’s version of " + active.conflict_key + "?",
                  description:
                    "This replaces the Vercel value in " +
                    active.project +
                    " / " +
                    name +
                    " or removes it if deleted in Envi. Sync will resume.",
                  action: "Use Envi version",
                  tone: "warning",
                })
              ) {
                await run({ action: "restore", mapping: active.id, key: active.conflict_key }, "Sync queued");
              }
            }}
          >
            Use Envi version
          </button>
        ) : (
          active.enabled && (
            <button
              disabled={busy}
              className="button ghost"
              onClick={() => run({ action: "retry", mapping: active.id }, "Sync check queued")}
            >
              {active.error ? "Retry sync" : "Check sync"}
            </button>
          )
        )}
      </div>
      </section>
      <details key={active.id} className="vi-history">
        <summary>
          <History size={15} />
          Sync history <ChevronDown size={14} aria-hidden="true" />
        </summary>
        {active.history?.length ? (
          active.history.map((h, i) => (
            <div className="vi-line" key={i}>
              <strong>{h.result}</strong>
              <span>{h.detail}</span>
              <time dateTime={h.occurred_at} title={new Date(h.occurred_at).toLocaleString()}>
                {relativeTime(h.occurred_at)}
              </time>
            </div>
          ))
        ) : (
          <p>Sync results will appear here.</p>
        )}
      </details>
      <details className="vi-history vi-foot">
        <summary>
          Manage connection · {team} <ChevronDown size={14} aria-hidden="true" />
        </summary>
        <div className="vi-line">
          <span>
            {team} · {siblings.length} linked {siblings.length === 1 ? "project" : "projects"}
          </span>
          <button
            className="button ghost danger-text"
            disabled={busy}
            onClick={async () => {
              if (
                await ask({
                  title: "Disconnect " + team + "?",
                  description:
                    "Sync will stop for " +
                    siblings.map((p) => p.project).join(", ") +
                    ". Projects and secrets stay in both services. Uninstall Envi in Vercel to revoke access.",
                  tone: "danger",
                  action: "Disconnect",
                })
              )
                await run({ action: "disconnect", installation }, "Vercel disconnected");
            }}
          >
            Disconnect team
          </button>
        </div>
      </details>
      {review && (!review.mapping || review.mapping === active.id) && (
        <Review
          installation={installation}
          mapping={review.mapping}
          environment={review.environment}
          scope={review.mapping ? active.project + " / " + name : team}
          items={review.items}
          close={() => setReview(undefined)}
          refresh={async () => {
            await refresh();
            if (!review.mapping) setReload((x) => x + 1);
          }}
        />
      )}
      {source && (
        <FormDialog className="vi-modal"
          title={"Map " + name}
          busy={busy}
          close={() => {
            setSource("");
            setError("");
          }}
        >
          <p>
            Choose the Envi environment for {active.project} / {name}. This changes the link only. Sync stays
            off.
          </p>
          <div className="vi-picker">
            Envi environment
            <Select
              ariaLabel="Envi environment"
              value={source}
              onChange={setSource}
              options={[{ id: active.environment_id, name: active.environment }, ...active.alternatives].map(
                (e) => ({ value: e.id, label: e.name }),
              )}
            />
          </div>
          {error && <p role="alert">{error}</p>}
          <div className="vi-actions">
            <button
              className="button accent"
              disabled={busy || source === active.environment_id}
              onClick={() =>
                run({ action: "map", mapping: active.id, environment: source }, "Source updated")
              }
            >
              Save mapping
            </button>
          </div>
        </FormDialog>
      )}
      {settings === active.id && (
        <FormDialog className="vi-modal"
          title={active.enabled ? "Sync settings" : "Enable sync?"}
          busy={busy}
          close={() => {
            setSettings("");
            setError("");
          }}
        >
          <p>
            <strong>
              {active.project} / {active.environment}
            </strong>{" "}
            → {team} / {name}
          </p>
          <p>
            Envi will send saved secrets to Vercel. Changes and deletions apply to managed variables,
            including ones you import.
          </p>
          {active.target !== "development" && (
            <label className="vi-toggle">
              <input type="checkbox" checked={deploy} onChange={(e) => setDeploy(e.target.checked)} />
              Redeploy {name} after changes
            </label>
          )}
          {error && <p role="alert">{error}</p>}
          <div className="vi-actions">
            {active.enabled && (
              <button
                className="button secondary"
                disabled={busy}
                onClick={() =>
                  run(
                    {
                      action: "configure",
                      mapping: active.id,
                      environment: active.environment_id,
                      enabled: false,
                      redeploy: false,
                    },
                    "Sync paused",
                  )
                }
              >
                Pause sync
              </button>
            )}
            <button
              className="button accent"
              disabled={busy}
              onClick={() =>
                run(
                  {
                    action: "configure",
                    mapping: active.id,
                    environment: active.environment_id,
                    enabled: true,
                    redeploy: deploy,
                  },
                  "Sync settings saved",
                )
              }
            >
              {active.enabled ? "Save settings" : "Enable " + name + " sync"}
            </button>
          </div>
        </FormDialog>
      )}
    </div>
  );
}
