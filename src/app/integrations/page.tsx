"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowLeft, Check, Copy, KeyRound, Plus, RotateCcw, Shield, Trash2 } from "lucide-react";

type Workspace = { id: string; name: string };
type Credential = { id: string; name: string; tokenPrefix: string; createdAt: string; lastUsedAt: string | null; expiresAt: string | null; revokedAt: string | null };

export default function IntegrationsPage() {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [workspaceId, setWorkspaceId] = useState("");
  const [credentials, setCredentials] = useState<Credential[]>([]);
  const [name, setName] = useState("Jarvis desktop");
  const [newToken, setNewToken] = useState("");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function loadCredentials(orgId: string) {
    if (!orgId) return;
    const response = await fetch(`/api/integrations/credentials?org_id=${encodeURIComponent(orgId)}`);
    const payload: { credentials?: Credential[]; error?: string } = await response.json();
    if (!response.ok) throw new Error(payload.error ?? "Could not load connections.");
    setCredentials(payload.credentials ?? []);
  }

  useEffect(() => {
    void fetch("/api/integrations/workspaces").then(async (response) => {
      const payload: { workspaces?: Workspace[]; error?: string } = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Sign in to manage connections.");
      const available = payload.workspaces ?? [];
      setWorkspaces(available);
      if (available[0]) {
        setWorkspaceId(available[0].id);
        await loadCredentials(available[0].id);
      }
    }).catch((error: unknown) => setMessage(error instanceof Error ? error.message : "Could not load workspaces."));
  }, []);

  async function chooseWorkspace(orgId: string) {
    setWorkspaceId(orgId);
    setNewToken("");
    try { await loadCredentials(orgId); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Could not load connections."); }
  }

  async function createCredential(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!workspaceId || !name.trim()) return;
    setBusy(true); setMessage(""); setNewToken("");
    try {
      const response = await fetch("/api/integrations/credentials", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orgId: workspaceId, name: name.trim() }) });
      const payload: { credential?: { token: string }; error?: string } = await response.json();
      if (!response.ok || !payload.credential) throw new Error(payload.error ?? "Could not create a connection.");
      setNewToken(payload.credential.token);
      await loadCredentials(workspaceId);
      setMessage("Connection created. Copy this token now; it will not be shown again.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not create a connection."); }
    finally { setBusy(false); }
  }

  async function revokeCredential(credentialId: string) {
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/integrations/credentials", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orgId: workspaceId, credentialId }) });
      const payload: { error?: string } = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Could not revoke the connection.");
      setMessage("Connection revoked.");
      await loadCredentials(workspaceId);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not revoke the connection."); }
    finally { setBusy(false); }
  }

  async function copyToken() {
    await navigator.clipboard.writeText(newToken);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  }

  return <main className="min-h-screen bg-background px-4 py-8 text-[#f3f4f5] sm:px-8">
    <div className="mx-auto max-w-3xl">
      <Link href="/" className="inline-flex items-center gap-2 text-xs text-muted transition hover:text-white"><ArrowLeft size={14} />Back to Ignite Alpha</Link>
      <div className="mt-7 flex items-start gap-3"><div className="mt-0.5 grid h-10 w-10 place-items-center rounded-xl border border-accent/20 bg-accent/[.08] text-accent"><KeyRound size={18} /></div><div><p className="text-[9px] font-semibold uppercase tracking-[1.6px] text-accent">VOICE CONNECTION</p><h1 className="mt-1 text-2xl font-semibold tracking-tight">Connect Jarvis</h1><p className="mt-2 max-w-xl text-sm leading-relaxed text-muted">Create a scoped bearer token for a local Jarvis MCP adapter. The adapter can submit tasks and check their status in this workspace.</p></div></div>

      {message && <div role="status" className="mt-5 rounded-lg border border-line bg-surface px-3 py-2.5 text-xs text-[#c9cdd2]">{message}</div>}
      <section className="mt-6 rounded-xl border border-line bg-surface p-4 sm:p-5">
        <div className="mb-4 flex items-center gap-2 text-sm font-medium"><Shield size={15} className="text-emerald" /> Workspace and token</div>
        {workspaces.length === 0 ? <p className="rounded-lg border border-line bg-black/10 p-3 text-xs text-muted">Create or join a workspace before connecting Jarvis.</p> : <>
          <label className="mb-1.5 block text-[11px] text-muted" htmlFor="workspace">Workspace</label>
          <select id="workspace" value={workspaceId} onChange={(event) => void chooseWorkspace(event.target.value)} className="h-10 w-full rounded-lg border border-line bg-[#100b09] px-3 text-xs outline-none focus:border-accent/60">{workspaces.map((workspace) => <option key={workspace.id} value={workspace.id}>{workspace.name}</option>)}</select>
          <form onSubmit={createCredential} className="mt-4 flex flex-col gap-2 sm:flex-row"><input value={name} onChange={(event) => setName(event.target.value)} maxLength={80} aria-label="Connection name" className="h-10 min-w-0 flex-1 rounded-lg border border-line bg-[#100b09] px-3 text-xs outline-none focus:border-accent/60" /><button disabled={busy || !name.trim()} className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-accent px-4 text-xs font-semibold text-[#10151a] disabled:opacity-50"><Plus size={14} />Create token</button></form>
        </>}
        {newToken && <div className="mt-4 rounded-lg border border-amber/25 bg-amber/[.06] p-3"><p className="text-[11px] font-medium text-amber">Copy this token now</p><p className="mt-1 text-[10px] text-[#c1b4a0]">Ignite stores only its hash. Closing this page means you’ll need to create a replacement.</p><div className="mt-2 flex gap-2"><code className="min-w-0 flex-1 break-all rounded-md border border-line bg-black/30 p-2 text-[10px] text-white">{newToken}</code><button onClick={() => void copyToken()} aria-label="Copy token" className="shrink-0 rounded-md border border-line px-3 text-accent hover:bg-white/5">{copied ? <Check size={15} /> : <Copy size={15} />}</button></div></div>}
      </section>

      <section className="mt-5 rounded-xl border border-line bg-surface">
        <div className="flex items-center justify-between border-b border-line px-4 py-3.5"><div><h2 className="text-xs font-semibold">Assistant connections</h2><p className="mt-1 text-[10px] text-muted">Tokens are tied to this workspace and can be revoked here.</p></div><button onClick={() => void loadCredentials(workspaceId)} disabled={!workspaceId || busy} aria-label="Refresh connections" className="rounded-md p-2 text-muted hover:bg-white/5 hover:text-white"><RotateCcw size={14} /></button></div>
        {credentials.length === 0 ? <p className="px-4 py-5 text-xs text-muted">No assistant tokens yet.</p> : <div className="divide-y divide-line">{credentials.map((credential) => <div key={credential.id} className="flex items-center gap-3 px-4 py-3"><KeyRound size={15} className={credential.revokedAt ? "text-[#70747b]" : "text-accent"} /><div className="min-w-0 flex-1"><div className="truncate text-xs font-medium">{credential.name}</div><div className="mt-1 text-[10px] text-muted"><code>{credential.tokenPrefix}…</code>{credential.revokedAt ? " · Revoked" : credential.lastUsedAt ? ` · Used ${new Date(credential.lastUsedAt).toLocaleString()}` : " · Never used"}</div></div>{!credential.revokedAt && <button disabled={busy} onClick={() => void revokeCredential(credential.id)} className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1.5 text-[10px] text-rose-300 hover:bg-rose-300/10 disabled:opacity-50"><Trash2 size={12} />Revoke</button>}</div>)}</div>}
      </section>
      <p className="mt-4 text-[10px] leading-relaxed text-muted">Tokens only allow task submission and task status reads. They do not approve actions, merge pull requests, or grant repository access. Do not paste a token into a model prompt.</p>
    </div>
  </main>;
}
