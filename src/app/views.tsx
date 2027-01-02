"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

export type Task = { id: string; title: string; agent: string; status: string; repository: string | null; result: Record<string, unknown> | null; createdAt: string; updatedAt: string; prompt: string | null; progress: { at: string; text: string }[] | null };
export type Repo = { id: string; fullName: string; defaultBranch: string };

const ACTIVE = ["queued", "running", "approved"];
const when = (date?: string | null) => (date ? new Date(date).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "Never");
const tone = (status: string) => (status === "failed" ? "text-rose" : status === "awaiting_approval" ? "text-amber" : status === "completed" ? "text-emerald" : "text-muted");
const words = (status: string) => status.replace(/_/g, " ");

export function TasksView({ tasks, open }: { tasks: Task[]; open: (id: string) => void }) {
  const [status, setStatus] = useState("all");
  const [query, setQuery] = useState("");
  const shown = tasks.filter((t) => (status === "all" || t.status === status) && `${t.title} ${t.repository}`.toLowerCase().includes(query.toLowerCase()));
  return <>
    <h1 className="text-2xl font-semibold">Tasks</h1>
    <div className="my-4 flex gap-2">
      <input aria-label="Search tasks" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by title or repository" className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 py-2" />
      <select aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value)} className="rounded-lg border border-line bg-surface px-2">
        <option value="all">All</option>
        {[...new Set(tasks.map((t) => t.status))].map((s) => <option key={s} value={s}>{words(s)}</option>)}
      </select>
    </div>
    <ul className="divide-y divide-line border-y border-line">{shown.map((t) => <li key={t.id}><button onClick={() => open(t.id)} className="flex w-full flex-wrap items-baseline gap-x-4 py-3 text-left hover:bg-surface">
      <span className="min-w-0 flex-1 basis-60 truncate">{t.title}</span><span className={tone(t.status)}>{words(t.status)}</span>
      <span className="w-full text-xs text-muted">{t.repository ?? "No repository"}, {when(t.createdAt)}</span>
    </button></li>)}</ul>
    {!shown.length && <p className="mt-4 text-muted">No tasks match. Start one from the chat.</p>}
  </>;
}

export function ReposView({ repos, tasks, ask }: { repos: Repo[]; tasks: Task[]; ask: (repoId: string) => void }) {
  const [note, setNote] = useState("");
  async function refresh() {
    const response = await fetch("/api/github/sync", { method: "POST" });
    const data = await response.json().catch(() => ({}));
    if (data.url) window.location.assign(data.url); else setNote(data.error ?? "Could not refresh repositories.");
  }
  return <>
    <h1 className="text-2xl font-semibold">Repositories</h1>
    <div className="my-4 flex flex-wrap gap-4 text-accent"><a href="https://github.com/settings/installations" target="_blank" rel="noreferrer">Add on GitHub</a><button onClick={() => void refresh()}>Refresh list</button></div>
    {note && <p role="alert" className="mb-3 text-amber">{note}</p>}
    <ul className="divide-y divide-line border-y border-line">{repos.map((repo) => {
      const own = tasks.filter((t) => t.repository === repo.fullName);
      return <li key={repo.id} className="flex flex-wrap items-center gap-3 py-3">
        <div className="min-w-0 flex-1 basis-60"><a href={`https://github.com/${repo.fullName}`} target="_blank" rel="noreferrer" className="block truncate font-medium">{repo.fullName}</a>
          <p className="text-xs text-muted">Branch {repo.defaultBranch}. {own.length} tasks, {own.filter((t) => ACTIVE.includes(t.status)).length} active</p></div>
        <button onClick={() => ask(repo.id)} className="rounded-lg border border-line px-3 py-2">Ask about this</button>
      </li>;
    })}</ul>
    {!repos.length && <p className="mt-4 text-muted">No repositories yet. <Link href="/onboarding" className="text-accent underline">Connect GitHub</Link></p>}
  </>;
}

type Bot = { id: string; name: string; lastUsedAt: string | null; revokedAt: string | null; expiresAt: string | null };
const AGENTS = [{ key: "devbot", name: "DevBot", does: "Plans and makes code changes" }, { key: "business_analyst", name: "Business analyst", does: "Studies your product" }];

export function AgentsView({ tasks, orgId, open }: { tasks: Task[]; orgId?: string; open: (id: string) => void }) {
  const [bots, setBots] = useState<Bot[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!orgId) return;
    const load = () => fetch(`/api/integrations/credentials?org_id=${orgId}`, { cache: "no-store" }).then((r) => r.json())
      .then((d) => { setBots(d.credentials ?? []); setError(d.error ?? ""); }).catch(() => setError("Could not load bots."));
    void load();
    const timer = window.setInterval(() => void load(), 15000);
    return () => window.clearInterval(timer);
  }, [orgId]);
  return <>
    <h1 className="text-2xl font-semibold">Agents and bots</h1>
    <h2 className="mt-5 font-semibold">Agents</h2>
    <ul className="divide-y divide-line border-y border-line">{AGENTS.map((agent) => {
      const own = tasks.filter((t) => t.agent === agent.key);
      const current = own.find((t) => t.status === "running") ?? own.find((t) => ACTIVE.includes(t.status));
      // Queued for over two minutes usually means the worker is not picking tasks up.
      const stuck = own.some((t) => t.status === "queued" && Date.now() - new Date(t.createdAt).getTime() > 120_000);
      return <li key={agent.key} className="py-3">
        <div className="flex justify-between gap-3"><span className="font-medium">{agent.name}</span><span className={stuck ? "text-rose" : current ? "text-accent" : "text-muted"}>{stuck ? "Stuck in queue" : current ? "Working" : "Idle"}</span></div>
        <p className="text-muted">{agent.does}</p>
        {current && <button onClick={() => open(current.id)} className="block max-w-full truncate text-accent">{current.title}</button>}
        {stuck && <p className="text-amber">Check that the Inngest worker is running.</p>}
        <p className="text-xs text-muted">{own.filter((t) => t.status === "completed").length} done, {own.filter((t) => t.status === "failed").length} failed. Last update: {when(own.map((t) => t.updatedAt).sort().pop())}</p>
      </li>;
    })}</ul>
    <div className="mt-6 flex justify-between"><h2 className="font-semibold">Connected bots</h2><Link href="/integrations" className="text-accent">Manage</Link></div>
    {error && <p role="alert" className="text-amber">{error}</p>}
    <ul className="divide-y divide-line border-y border-line">{bots.map((bot) => <li key={bot.id} className="flex justify-between gap-3 py-3">
      <span className="min-w-0 truncate">{bot.name}</span>
      <span className="text-right text-muted">{bot.revokedAt ? "Revoked" : bot.expiresAt && new Date(bot.expiresAt) < new Date() ? "Expired" : `Last used: ${when(bot.lastUsedAt)}`}</span>
    </li>)}</ul>
    {!bots.length && !error && <p className="mt-3 text-muted">No bots connected. Use Manage to connect one, such as Jarvis.</p>}
  </>;
}
