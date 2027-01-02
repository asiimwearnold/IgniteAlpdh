"use client";

import { FormEvent, useEffect, useState } from "react";
import { ArrowRight, Check, Github, LoaderCircle, LockKeyhole, ShieldCheck } from "lucide-react";

type Repository = { id: string; full_name: string; default_branch: string };

export default function OnboardingPage() {
  const [organizationName, setOrganizationName] = useState("");
  const [orgId, setOrgId] = useState("");
  const [repositories, setRepositories] = useState<Repository[]>([]);
  const [message, setMessage] = useState("");
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const appConfigured = Boolean(process.env.NEXT_PUBLIC_GITHUB_APP_SLUG);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const returnedOrgId = params.get("org_id");
    const githubStatus = params.get("github");
    if (githubStatus === "requested") setMessage("A GitHub organization owner must approve the App installation request.");
    if (githubStatus === "no-repositories") setMessage("The GitHub App was installed, but no repositories were granted. Reopen the installation and select at least one repository.");
    if (githubStatus === "not-installed") setMessage("The app is not installed yet. Use Continue to GitHub App.");
    if (["invalid", "expired", "already-linked", "failed"].includes(githubStatus ?? "")) setMessage("GitHub setup did not finish. Check the App setup URL, permissions, and installation access, then try again.");
    if (githubStatus === "connected" && returnedOrgId) {
      setOrgId(returnedOrgId);
      setConnected(true);
      void fetch(`/api/github/repositories?org_id=${encodeURIComponent(returnedOrgId)}`).then(async (response) => {
        const result = await response.json() as { repositories?: Repository[] };
        if (response.ok && result.repositories) setRepositories(result.repositories);
      }).catch(() => setMessage("GitHub connected, but the repository list could not be loaded."));
    }
  }, []);

  // Returning users see their connected repositories instead of the first-time form.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).has("github")) return;
    void fetch("/api/dashboard", { cache: "no-store" }).then(async (response) => {
      const result = await response.json() as { repositories?: { id: string; fullName: string; defaultBranch: string }[] };
      if (!response.ok || !result.repositories?.length) return;
      setRepositories(result.repositories.map((item) => ({ id: item.id, full_name: item.fullName, default_branch: item.defaultBranch })));
      setConnected(true);
    }).catch(() => undefined);
  }, []);

  async function refreshRepositories() {
    const response = await fetch("/api/github/sync", { method: "POST" });
    const result = await response.json().catch(() => ({})) as { url?: string; error?: string };
    if (result.url) window.location.assign(result.url);
    else setMessage(result.error ?? "Could not refresh the repository list.");
  }

  async function connectInstalledApp() {
    const response = await fetch("/api/onboarding", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ organizationName: organizationName.trim() || "My workspace" }) });
    if (response.ok) await refreshRepositories();
    else setMessage("Could not prepare your workspace. Sign in and try again.");
  }

  async function createWorkspaceAndConnect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const workspaceResponse = await fetch("/api/onboarding", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ organizationName }),
      });
      const workspaceResult = await workspaceResponse.json() as { orgId?: string; error?: string };
      if (!workspaceResponse.ok || !workspaceResult.orgId) throw new Error(workspaceResult.error ?? "Could not create workspace.");

      const installResponse = await fetch("/api/github/install", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ orgId: workspaceResult.orgId }),
      });
      const installResult = await installResponse.json() as { installUrl?: string; error?: string };
      if (!installResponse.ok || !installResult.installUrl) throw new Error(installResult.error ?? "Could not start GitHub installation.");
      window.location.assign(installResult.installUrl);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not start setup.");
      setBusy(false);
    }
  }

  return <main className="grid min-h-screen place-items-center bg-background px-4 py-10 text-[#f7f9f9]">
    <section className="w-full max-w-[560px] rounded-2xl border border-line bg-surface p-5 shadow-2xl sm:p-7">
      <a href="/" className="mb-8 inline-flex items-center gap-2 text-[12px] font-semibold"> <span className="grid h-7 w-7 place-items-center rounded-lg bg-accent font-black italic text-[#10151a]">i</span>ignite<span className="-ml-2 text-accent">alpha</span></a>
      {connected ? <>
        <div className="mb-5 flex h-11 w-11 items-center justify-center rounded-xl border border-emerald/20 bg-emerald/[.08] text-emerald"><Check size={20} /></div>
        <p className="mb-2 text-[9px] font-semibold uppercase tracking-[1.7px] text-emerald">GITHUB CONNECTED</p>
        <h1 className="text-[24px] font-semibold tracking-tight">Your repositories are ready</h1>
        <p className="mt-2 text-[12px] text-muted">Ignite Alpha can access the repositories selected during GitHub App installation.</p>
        <div className="mt-5 divide-y divide-line rounded-xl border border-line">{repositories.map((repository) => <div key={repository.id} className="flex items-center gap-3 px-3.5 py-3"><Github size={15} className="text-muted" /><span className="min-w-0 flex-1 truncate text-[11px] font-medium">{repository.full_name}</span><span className="text-[9px] text-muted">{repository.default_branch}</span></div>)}</div>
        <div className="mt-4 flex flex-wrap gap-4 text-[11px] text-accent"><a href="https://github.com/settings/installations" target="_blank" rel="noreferrer">Add repositories on GitHub</a><button type="button" onClick={refreshRepositories}>Refresh this list</button></div>
        {message && <p role="status" className="mt-3 text-[10px] text-muted">{message}</p>}
        <a href="/" className="mt-5 flex min-h-11 items-center justify-center gap-2 rounded-lg bg-accent px-4 text-[11px] font-semibold text-[#10151a]">Open command center <ArrowRight size={14} /></a>
      </> : <>
        <p className="mb-2 text-[9px] font-semibold uppercase tracking-[1.7px] text-accent">FIRST, YOUR WORKSPACE</p>
        <h1 className="text-[24px] font-semibold tracking-tight">Connect your GitHub repository</h1>
        <p className="mt-2 text-[12px] leading-relaxed text-muted">Create your workspace, then authorize the Ignite Alpha GitHub App to access selected repositories.</p>
        <div className="mt-5 grid gap-3 sm:grid-cols-2"><div className="rounded-xl border border-line bg-white/[.02] p-3.5"><ShieldCheck size={15} className="mb-2 text-accent" /><div className="text-[10px] font-medium">Your account</div><p className="mt-1 text-[9px] leading-relaxed text-muted">Verified by your Supabase magic-link sign-in.</p></div><div className="rounded-xl border border-line bg-white/[.02] p-3.5"><LockKeyhole size={15} className="mb-2 text-accent" /><div className="text-[10px] font-medium">Repository access</div><p className="mt-1 text-[9px] leading-relaxed text-muted">Granted by you in GitHub’s App installation screen.</p></div></div>
        <form onSubmit={createWorkspaceAndConnect} className="mt-5 space-y-3.5"><label htmlFor="workspace" className="block text-[10px] font-medium text-[#c9cdd2]">Workspace name</label><input id="workspace" required maxLength={120} value={organizationName} onChange={(event) => setOrganizationName(event.target.value)} placeholder="Your team or company" className="h-11 w-full rounded-lg border border-line bg-[#100b09] px-3 text-[12px] outline-none placeholder:text-[#786b63] focus:border-accent/60" />
          <button type="submit" disabled={busy || !appConfigured} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-accent px-4 text-[11px] font-semibold text-[#10151a] transition hover:bg-[#bed9ec] disabled:cursor-not-allowed disabled:opacity-50">{busy ? <><LoaderCircle size={14} className="animate-spin" />Preparing secure install…</> : <><Github size={15} />Continue to GitHub App <ArrowRight size={14} /></>}</button>
        </form>
        <button type="button" onClick={connectInstalledApp} className="mt-3 w-full text-[11px] text-accent">Already installed the app? Connect it</button>
        {!appConfigured && <p className="mt-3 rounded-lg border border-amber/20 bg-amber/[.06] p-3 text-[10px] leading-relaxed text-[#b5a58a]">Set <code className="rounded bg-black/25 px-1 py-0.5">NEXT_PUBLIC_GITHUB_APP_SLUG</code> and the server-side GitHub App keys in <code className="rounded bg-black/25 px-1 py-0.5">.env.local</code> to enable this step.</p>}
        {message && <p role="status" className="mt-3 rounded-lg border border-line bg-white/[.025] p-3 text-[10px] leading-relaxed text-[#b8bdc4]">{message}</p>}
        <p className="mt-5 text-[9px] leading-relaxed text-muted">GitHub may require an organization owner to approve the installation. Your account and repository authorization are separate steps.</p>
      </>}
    </section>
  </main>;
}
