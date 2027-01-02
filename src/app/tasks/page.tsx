"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { Activity, ArrowLeft, ArrowRight, LoaderCircle, Plus, X } from "lucide-react";

type Task = {
  id: string;
  title: string;
  agent: string;
  status: "queued" | "running" | "awaiting_approval" | "completed" | "failed" | "cancelled";
  repository: string | null;
  result: unknown;
  createdAt: string;
  updatedAt: string;
};
type Workspace = { id: string; name: string };
type Repository = { id: string; full_name: string; default_branch: string };

function resultSummary(value: unknown): { message: string; pullUrl: string | null } {
  if (typeof value !== "object" || value === null) return { message: "", pullUrl: null };
  const result = value as Record<string, unknown>;
  const pullRequest = typeof result.pullRequest === "object" && result.pullRequest !== null ? result.pullRequest as Record<string, unknown> : {};
  return {
    message: typeof result.message === "string" ? result.message : typeof result.stage === "string" ? result.stage.replaceAll("_", " ") : "",
    pullUrl: typeof pullRequest.pullUrl === "string" ? pullRequest.pullUrl : null,
  };
}

export default function TasksPage() {
  const [items, setItems] = useState<Task[]>([]);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [repositories, setRepositories] = useState<Repository[]>([]);
  const [orgId, setOrgId] = useState("");
  const [repositoryId, setRepositoryId] = useState("");
  const [title, setTitle] = useState("");
  const [prompt, setPrompt] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [busy, setBusy] = useState(false);

  async function loadTasks() {
    const response = await fetch("/api/tasks", { cache: "no-store" });
    const payload = await response.json() as { tasks?: Task[]; error?: string };
    if (!response.ok) throw new Error(payload.error ?? "Could not load agent activity.");
    setItems(payload.tasks ?? []);
  }

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const response = await fetch("/api/tasks", { cache: "no-store" });
        const payload = await response.json() as { tasks?: Task[]; error?: string };
        if (!response.ok) throw new Error(payload.error ?? "Could not load agent activity.");
        if (active) { setItems(payload.tasks ?? []); setMessage(""); }
      } catch (error) {
        if (active) setMessage(error instanceof Error ? error.message : "Could not load agent activity.");
      } finally { if (active) setLoading(false); }
    };
    void load();
    const timer = window.setInterval(() => { void load(); }, 8_000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);

  useEffect(() => {
    let active = true;
    void fetch("/api/integrations/workspaces", { cache: "no-store" }).then(async (response) => {
      const payload = await response.json() as { workspaces?: Workspace[] };
      if (active && response.ok) {
        setWorkspaces(payload.workspaces ?? []);
        if (payload.workspaces?.[0]) setOrgId(payload.workspaces[0].id);
      }
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!orgId) { setRepositories([]); setRepositoryId(""); return; }
    let active = true;
    void fetch(`/api/github/repositories?org_id=${encodeURIComponent(orgId)}`, { cache: "no-store" }).then(async (response) => {
      const payload = await response.json() as { repositories?: Repository[] };
      if (active && response.ok) {
        setRepositories(payload.repositories ?? []);
        setRepositoryId(payload.repositories?.[0]?.id ?? "");
      }
    }).catch(() => { if (active) setRepositories([]); });
    return () => { active = false; };
  }, [orgId]);

  async function createTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/tasks", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ orgId, repositoryId, agent: "devbot", title, prompt }),
      });
      const payload = await response.json() as { error?: string };
      if (!response.ok) throw new Error(payload.error ?? "Could not create task.");
      setShowCreate(false);
      setTitle("");
      setPrompt("");
      await loadTasks();
      setMessage("DevBot is analyzing the repository. You’ll see its plan here when it’s ready for review.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not create task.");
    } finally { setBusy(false); }
  }

  return <main className="min-h-screen bg-background px-4 py-6 text-white sm:px-8 sm:py-9">
    <div className="mx-auto max-w-4xl">
      <Link href="/" className="text-[11px] text-muted hover:text-white">← Dashboard</Link>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-3"><div className="grid h-10 w-10 place-items-center rounded-xl border border-accent/20 bg-accent/[.07] text-accent"><Activity size={17} /></div><div><p className="text-[9px] font-semibold uppercase tracking-[1.5px] text-accent">Live workspace data</p><h1 className="mt-1 text-xl font-semibold">Agent activity</h1></div></div><button onClick={() => setShowCreate(true)} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-accent px-3.5 text-[11px] font-semibold text-[#10151a]"><Plus size={14} />New DevBot task</button></div>
      <p className="mt-3 text-[12px] text-muted">Task state refreshes automatically while agent work is running.</p>
      <section className="mt-6 overflow-hidden rounded-xl border border-line bg-surface">
        {loading ? <div className="flex items-center gap-2 p-6 text-[12px] text-muted"><LoaderCircle size={14} className="animate-spin" />Loading tasks…</div> : items.length === 0 ? <div className="p-8 text-center text-[12px] text-muted">No agent tasks have been created yet.</div> : <div className="divide-y divide-line">{items.map((task) => {
          const summary = resultSummary(task.result);
          return <article key={task.id} className="flex flex-wrap items-center gap-3 px-4 py-4 sm:px-5"><span className={`h-2 w-2 shrink-0 rounded-full ${task.status === "completed" ? "bg-emerald" : task.status === "failed" ? "bg-rose-400" : task.status === "awaiting_approval" ? "bg-amber" : "bg-accent animate-pulse"}`} /><div className="min-w-0 flex-1"><h2 className="truncate text-[12px] font-semibold">{task.title}</h2><p className="mt-1 truncate text-[10px] text-muted">{task.agent} · {task.repository ?? "No repository"} · Updated {new Date(task.updatedAt).toLocaleString()}</p>{summary.message && <p className="mt-1.5 text-[10px] text-[#b9bdc4]">{summary.message}</p>}</div><span className="rounded-full border border-line bg-black/15 px-2.5 py-1 text-[9px] uppercase tracking-wide text-[#c9cdd2]">{task.status.replaceAll("_", " ")}</span>{summary.pullUrl && <a href={summary.pullUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-[10px] text-accent">Open PR <ArrowRight size={12} /></a>}{task.status === "awaiting_approval" && <Link href="/approvals" className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-amber/20 bg-amber/[.06] px-3 text-[10px] font-medium text-amber">Review <ArrowRight size={12} /></Link>}</article>;
        })}</div>}
      </section>
      {message && <p role="status" className="mt-3 rounded-lg border border-line bg-surface p-3 text-[11px] text-[#c9cdd2]">{message}</p>}
    </div>
    {showCreate && <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-5"><button onClick={() => setShowCreate(false)} className="absolute inset-0" aria-label="Close task form" /><form onSubmit={(event) => void createTask(event)} className="relative z-10 w-full max-w-[520px] space-y-4 rounded-t-2xl border border-line bg-[#17110e] p-5 shadow-2xl sm:rounded-2xl sm:p-6"><div className="flex items-start justify-between gap-4"><div><p className="text-[9px] font-semibold uppercase tracking-[1.5px] text-accent">DevBot</p><h2 className="mt-1 text-lg font-semibold">Create a repository task</h2><p className="mt-1 text-[11px] leading-relaxed text-muted">DevBot will inspect the repository and ask for approval before execution.</p></div><button type="button" onClick={() => setShowCreate(false)} className="rounded-lg p-2 text-muted hover:bg-white/[.06] hover:text-white" aria-label="Close"><X size={16} /></button></div>
      <label className="block text-[10px] font-medium text-[#c9cdd2]">Workspace<select required value={orgId} onChange={(event) => setOrgId(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-lg border border-line bg-[#0c0d0f] px-3 text-[12px] text-white">{workspaces.map((workspace) => <option key={workspace.id} value={workspace.id}>{workspace.name}</option>)}</select></label>
      <label className="block text-[10px] font-medium text-[#c9cdd2]">Repository<select required value={repositoryId} onChange={(event) => setRepositoryId(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-lg border border-line bg-[#0c0d0f] px-3 text-[12px] text-white"><option value="">Choose a linked repository</option>{repositories.map((repository) => <option key={repository.id} value={repository.id}>{repository.full_name} · {repository.default_branch}</option>)}</select></label>
      <label className="block text-[10px] font-medium text-[#c9cdd2]">Task title<input required maxLength={160} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Fix the signup redirect on mobile" className="mt-1.5 min-h-11 w-full rounded-lg border border-line bg-[#0c0d0f] px-3 text-[12px] text-white outline-none focus:border-accent/50" /></label>
      <label className="block text-[10px] font-medium text-[#c9cdd2]">What should DevBot do?<textarea required maxLength={12_000} value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="Describe the outcome, relevant constraints, and how you’ll know it works." className="mt-1.5 min-h-28 w-full resize-y rounded-lg border border-line bg-[#0c0d0f] px-3 py-2.5 text-[12px] leading-relaxed text-white outline-none placeholder:text-[#737780] focus:border-accent/50" /></label>
      {!repositories.length && <p className="rounded-lg border border-amber/20 bg-amber/[.05] p-3 text-[10px] leading-relaxed text-amber">Connect a repository before creating a DevBot task.</p>}
      <button type="submit" disabled={busy || !repositoryId || !orgId} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-accent text-[11px] font-semibold text-[#10151a] disabled:opacity-50">{busy ? <LoaderCircle size={14} className="animate-spin" /> : <Plus size={14} />}Queue task</button>
    </form></div>}
  </main>;
}
