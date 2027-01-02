"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity, ArrowDownRight, ArrowRight, ArrowUpRight, Bell, Bot, Boxes, Check,
  ChevronDown, CircleHelp, Command, GitBranch, GitPullRequest, Globe2, LayoutDashboard,
  Github, Link2, Menu, MoreHorizontal, Plus, Radio, Search, Settings2, ShieldCheck, Sparkles,
  X,
} from "lucide-react";

type IconType = typeof Activity;

const navItems: { label: string; icon: IconType; badge?: string; active?: boolean }[] = [
  { label: "Overview", icon: LayoutDashboard, active: true },
  { label: "Agent activity", icon: Activity },
  { label: "Approvals", icon: ShieldCheck },
  { label: "Integrations", icon: Link2 },
];

type Data = {
  error?: string; email?: string; org?: { name: string }; repo?: { fullName: string } | null; repositories?: { id: string; fullName: string; defaultBranch: string }[]; pending?: number;
  tasks?: { id: string; agent: string; title: string; status: string; createdAt: string }[];
  totals?: { status: string; total: number }[];
  profile?: { profile: { value_proposition: string; target_audience: string; tech_stack: string[] }; confidence: number } | null;
};

function Mark({ small = false }: { small?: boolean }) {
  return <div className={`relative flex shrink-0 items-center justify-center rounded-xl bg-accent text-[#10151a] shadow-glow ${small ? "h-8 w-8 rounded-[10px]" : "h-9 w-9"}`}><span className="text-[19px] font-black italic leading-none">i</span><span className="absolute right-[7px] top-[6px] h-[5px] w-[5px] rounded-full bg-[#10151a]" /></div>;
}

function Avatar({ initials, tone }: { initials: string; tone: string }) {
  const colors: Record<string, string> = { blue: "border-accent/25 bg-accent/10 text-accent", violet: "border-violet-400/20 bg-violet-400/10 text-violet-300", green: "border-emerald/20 bg-emerald/10 text-emerald" };
  return <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border text-[11px] font-semibold ${colors[tone] ?? colors.blue}`}><Bot size={17} strokeWidth={1.7} /></div>;
}

export default function Dashboard() {
  const router = useRouter();
  const [mobileNav, setMobileNav] = useState(false);
  const [connectOpen, setConnectOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeView, setActiveView] = useState("Overview");
  const [toast, setToast] = useState("");
  const [tab, setTab] = useState("Everything");
  const githubAppSlug = process.env.NEXT_PUBLIC_GITHUB_APP_SLUG;
  const githubAppConfigured = Boolean(githubAppSlug);
  const [data, setData] = useState<Data>({});
  const load = () => fetch("/api/dashboard").then((r) => r.json()).then(setData).catch(() => setData({ error: "Could not load your workspace." }));
  useEffect(() => { void load(); const timer = window.setInterval(load, 10_000); return () => window.clearInterval(timer); }, []);
  const workspace = data.org?.name ?? "No workspace yet";
  const total = (status: string) => data.totals?.find((row) => row.status === status)?.total ?? 0;
  const analyse = async () => {
    const response = await fetch("/api/dashboard", { method: "POST" });
    showToast(response.ok ? "Analysis started" : (await response.json().catch(() => ({}))).error ?? "Could not start the analysis");
    void load();
  };
  const showToast = (message: string) => { setToast(message); window.setTimeout(() => setToast(""), 2600); };
  const navigateTo = (view: string) => {
    if (view === "Approvals" || view === "Agent activity") {
      setMobileNav(false);
      setSearchOpen(false);
      router.push(view === "Approvals" ? "/approvals" : "/tasks");
      return;
    }
    setActiveView(view);
    setMobileNav(false);
    setSearchOpen(false);
    setSearchQuery("");
    if (view === "Approvals") setTab("Needs me");
    else if (view === "Agent activity") setTab("Everything");
    else if (view === "Overview") setTab("Everything");
    if (view === "Integrations") setConnectOpen(true);
    else if (view === "Overview") window.scrollTo({ top: 0, behavior: "smooth" });
    else document.getElementById("activity")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen(true);
      } else if (event.key === "Escape") {
        setSearchOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const commands = [
    { label: "Overview", description: "Go to workspace overview", icon: LayoutDashboard, action: () => navigateTo("Overview") },
    { label: "Agent activity", description: "Review recent agent work", icon: Activity, action: () => navigateTo("Agent activity") },
    { label: "Approvals", description: "Show items waiting for review", icon: ShieldCheck, action: () => navigateTo("Approvals") },
    { label: "Integrations", description: "Manage connected services", icon: Link2, action: () => navigateTo("Integrations") },
    { label: "Connect a repository", description: "Install the GitHub App", icon: Github, action: () => { setSearchOpen(false); setConnectOpen(true); } },
  ].filter((command) => `${command.label} ${command.description}`.toLowerCase().includes(searchQuery.toLowerCase()));

  return (
    <main className="min-h-screen bg-background text-[#f3f4f5]">
      <div className="flex min-h-screen">
        <aside className={`${mobileNav ? "translate-x-0" : "-translate-x-full"} fixed inset-y-0 left-0 z-40 flex w-[248px] flex-col border-r border-line bg-[#100b09] transition-transform duration-200 lg:static lg:translate-x-0`}>
          <div className="flex h-[68px] items-center justify-between border-b border-line px-5">
            <a href="#home" className="flex items-center gap-3"><Mark /><span className="text-[15px] font-semibold tracking-[-.35px]">ignite<span className="text-accent">alpha</span></span></a>
            <button onClick={() => setMobileNav(false)} className="rounded-lg p-2 text-muted hover:bg-white/5 lg:hidden" aria-label="Close navigation"><X size={18} /></button>
            <button className="hidden rounded-md p-1.5 text-muted hover:bg-white/5 lg:block" aria-label="Collapse sidebar"><Command size={15} /></button>
          </div>
          <div className="px-3 pt-5">
            <button className="flex w-full items-center gap-2 rounded-lg border border-line bg-white/[.025] px-3 py-2.5 text-left hover:border-white/15">
              <div className="flex h-6 w-6 items-center justify-center rounded-md bg-[#242629] text-[10px] font-bold text-white">A</div>
              <div className="min-w-0 flex-1"><div className="truncate text-[12px] font-medium">{workspace}</div></div>
              <ChevronDown size={14} className="text-muted" />
            </button>
          </div>
          <div className="px-3 pt-7">
            <div className="mb-2 px-2 text-[9px] font-semibold uppercase tracking-[1.6px] text-[#666b73]">Workspace</div>
            <nav className="space-y-0.5">{navItems.map((item) => <button key={item.label} onClick={() => navigateTo(item.label)} aria-current={activeView === item.label ? "page" : undefined} className={`flex w-full items-center gap-3 rounded-lg px-2.5 py-[9px] text-[12px] transition ${activeView === item.label ? "bg-white/[.07] text-white" : "text-[#969aa2] hover:bg-white/[.035] hover:text-white"}`}><item.icon size={15} strokeWidth={1.8} /><span className="flex-1 text-left">{item.label}</span>{item.badge && <span className="rounded-md border border-amber/20 bg-amber/[.08] px-1.5 py-0.5 text-[10px] font-medium text-amber">{item.badge}</span>}</button>)}</nav>
          </div>
          <div className="px-3 pt-8">
            <div className="mb-2 flex items-center justify-between px-2"><span className="text-[9px] font-semibold uppercase tracking-[1.6px] text-[#666b73]">Projects</span><button onClick={() => setConnectOpen(true)} className="rounded p-1 text-muted hover:bg-white/5 hover:text-white" aria-label="Add project"><Plus size={14} /></button></div>
            <button className="flex w-full items-center gap-3 rounded-lg bg-white/[.07] px-2.5 py-[9px] text-left text-[12px]"><div className="flex h-[19px] w-[19px] items-center justify-center rounded-[5px] border border-line bg-[#181a1d]"><GitBranch size={11} className="text-muted" /></div><span className="flex-1 font-medium">{data.repo?.fullName ?? "No repository"}</span><span className="h-1.5 w-1.5 rounded-full bg-emerald shadow-[0_0_8px_#43d9a3]" /></button>
            <button onClick={() => setConnectOpen(true)} className="mt-1 flex w-full items-center gap-3 rounded-lg px-2.5 py-2.5 text-[11px] text-muted transition hover:bg-white/[.035] hover:text-white"><Plus size={14} />Connect a repository</button>
          </div>
          <div className="mt-auto p-3">
            <button className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-[11px] text-muted hover:bg-white/[.035] hover:text-white"><Settings2 size={15} />Settings<span className="ml-auto text-[10px] text-[#5e6269]">⌘ ,</span></button>
            <button className="mt-1 flex w-full items-center gap-2.5 rounded-lg px-2 py-2.5 text-left hover:bg-white/[.035]"><div className="flex h-7 w-7 items-center justify-center rounded-full bg-[#34302d] text-[10px] font-semibold text-[#e2c8b8]"><Bot size={13} /></div><span className="flex-1 text-[11px] font-medium">{data.email || "Not signed in"}</span><MoreHorizontal size={15} className="text-muted" /></button>
          </div>
        </aside>

        {mobileNav && <button onClick={() => setMobileNav(false)} className="fixed inset-0 z-30 bg-black/60 lg:hidden" aria-label="Close menu overlay" />}
        <section className="min-w-0 flex-1">
          <header className="sticky top-0 z-20 flex h-[58px] items-center justify-between border-b border-line bg-background/90 px-4 backdrop-blur-md sm:px-7 lg:px-10">
            <div className="flex items-center gap-3"><button onClick={() => setMobileNav(true)} className="rounded-md p-1.5 text-muted hover:bg-white/5 lg:hidden" aria-label="Open navigation"><Menu size={19} /></button><div className="flex items-center gap-2 text-[11px] text-muted"><span className="hidden sm:inline">{workspace}</span><span className="hidden text-[#4b4e54] sm:inline">/</span><span className="text-[#d8dade]">{activeView}</span></div></div>
            <div className="flex items-center gap-2 sm:gap-3"><button onClick={() => { setSearchQuery(""); setSearchOpen(true); }} aria-haspopup="dialog" className="hidden items-center gap-2 rounded-md border border-line px-2.5 py-1.5 text-[10px] text-[#838891] hover:bg-white/[.035] sm:flex"><Search size={12} />Search <span className="ml-3 rounded border border-line px-1 py-0.5 text-[9px]">⌘ K</span></button><button onClick={() => showToast("No new notifications")} className="relative rounded-lg p-2 text-muted hover:bg-white/[.05] hover:text-white" aria-label="Notifications"><Bell size={16} /><span className="absolute right-[6px] top-[6px] h-1.5 w-1.5 rounded-full bg-accent ring-2 ring-background" /></button><div className="hidden h-5 w-px bg-line sm:block" /><div className="hidden items-center gap-1.5 text-[10px] text-muted sm:flex"><Radio size={12} className="text-emerald" />Live</div></div>
          </header>

          <div className="mx-auto max-w-[1180px] px-4 pb-24 pt-8 sm:px-7 sm:pt-10 lg:px-10">
            <div className="mb-7 flex flex-wrap items-end justify-between gap-4 sm:mb-9">
              <div><div className="mb-2.5 flex items-center gap-2 text-[9px] font-semibold uppercase tracking-[1.8px] text-[#8b949e]"><span className="h-px w-4 bg-accent" />MISSION CONTROL <span className="text-[#343a40]">/</span> WORKSPACE OVERVIEW</div><h1 className="text-[25px] font-semibold tracking-[-1px] sm:text-[30px]">Welcome back<span className="text-accent">.</span></h1><p className="mt-2 text-[12px] text-muted sm:text-[13px]">{data.error ?? "The latest across your workspace."}</p></div>
              <button onClick={() => router.push("/tasks")} className="flex items-center gap-2 rounded-lg bg-accent px-3.5 py-2.5 text-[11px] font-semibold text-[#10151a] shadow-glow transition hover:bg-[#bed9ec]"><Plus size={14} strokeWidth={2.5} />New task</button>
            </div>

            <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[
                { label: "Running", value: total("running"), foot: "right now", trend: "flat", icon: Bot, color: "text-emerald", dot: "bg-emerald" },
                { label: "Completed", value: total("completed"), foot: "all time", trend: "flat", icon: Check, color: "text-accent", dot: "bg-accent" },
                { label: "Awaiting approval", value: data.pending ?? 0, foot: "pending", trend: "flat", icon: ShieldCheck, color: "text-amber", dot: "bg-amber" },
                { label: "Failed", value: total("failed"), foot: "all time", trend: "flat", icon: Activity, color: "text-[#ae97ff]", dot: "bg-[#ae97ff]" },
              ].map((item) => <div key={item.label} className="rounded-xl border border-line bg-surface px-3.5 py-3.5 sm:px-4 sm:py-4"><div className="flex items-center justify-between"><span className="text-[10px] text-[#969aa2] sm:text-[11px]">{item.label}</span><item.icon size={14} className={item.color} strokeWidth={1.8} /></div><div className="mt-3 flex items-baseline gap-2"><span className="text-[25px] font-semibold tracking-[-1.2px] sm:text-[28px]">{item.value}</span>{item.trend === "up" && <ArrowUpRight size={13} className="text-emerald" />}</div><div className="mt-1.5 flex items-center gap-1.5"><span className={`h-1 w-1 rounded-full ${item.dot}`} /><span className="text-[9px] text-[#797e86] sm:text-[10px]">{item.foot}</span></div></div>)}
            </div>

            <div className="mb-6 grid gap-4 xl:grid-cols-[1.65fr_1fr]">
              <div id="activity" className="min-w-0 scroll-mt-20 rounded-xl border border-line bg-surface">
                <div className="flex items-center justify-between border-b border-line px-5 py-3.5"><h2 className="text-[12px] font-semibold">Recent tasks</h2>
                  <div className="flex gap-1">{["Everything", "Needs me"].map((label) => <button key={label} onClick={() => setTab(label)} aria-pressed={tab === label} className={`rounded-md px-2 py-1.5 text-[10px] ${tab === label ? "bg-[#222428] text-white" : "text-muted"}`}>{label}</button>)}</div></div>
                <div className="divide-y divide-line">
                  {(data.tasks ?? []).filter((task) => tab !== "Needs me" || task.status === "awaiting_approval").map((task) => <div key={task.id} className="flex items-center gap-3 px-5 py-3.5"><Avatar initials="" tone="blue" /><div className="min-w-0 flex-1"><div className="truncate text-[11px]">{task.title}</div><div className="mt-1 text-[9px] text-muted">{task.agent} · {new Date(task.createdAt).toLocaleString()}</div></div><span className="text-[10px] text-[#c6c8cc]">{task.status}</span></div>)}
                  {!data.tasks?.length && <p className="px-5 py-8 text-center text-[11px] text-muted">No tasks yet.</p>}
                </div>
              </div>
              <div className="rounded-xl border border-line bg-surface p-5">
                <div className="flex items-center gap-2"><Sparkles size={14} className="text-accent" /><h2 className="text-[12px] font-semibold">Business profile</h2></div>
                {data.profile ? <div className="mt-3 space-y-2 text-[11px] leading-relaxed text-[#9a9ea5]"><p>{data.profile.profile.value_proposition}</p><p>For: {data.profile.profile.target_audience}</p><p>{data.profile.profile.tech_stack.join(" · ")}</p><p>{Math.round(data.profile.confidence * 100)}% confidence (model’s own estimate)</p></div> : <p className="mt-3 text-[11px] text-muted">No profile yet.</p>}
                <button onClick={analyse} disabled={!data.repo} className="mt-4 w-full rounded-lg border border-line py-2 text-[11px] text-[#c8cacf] disabled:opacity-40">Analyse repository</button>
              </div>
            </div>

            <div className="mb-6 rounded-xl border border-line bg-surface">
              <div className="flex items-center justify-between border-b border-line px-5 py-3.5"><h2 className="text-[12px] font-semibold">Connected repositories</h2><Link href="/onboarding" className="text-[11px] text-accent">Manage</Link></div>
              <div className="divide-y divide-line">
                {(data.repositories ?? []).map((item) => <div key={item.id} className="flex items-center gap-3 px-5 py-3"><Github size={14} className="text-muted" /><span className="min-w-0 flex-1 truncate text-[11px]">{item.fullName}</span><span className="text-[9px] text-muted">{item.defaultBranch}</span></div>)}
                {!data.repositories?.length && <p className="px-5 py-6 text-center text-[11px] text-muted">No repositories connected yet.</p>}
              </div>
            </div>

            <div className="relative overflow-hidden rounded-xl border border-line bg-[#080a0c] p-4 sm:flex sm:items-center sm:justify-between sm:gap-5 sm:px-5"><div className="absolute inset-y-0 left-0 w-1 bg-gradient-to-b from-accent via-accent/30 to-transparent" /><div className="flex items-start gap-3"><div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-[#111316]"><Globe2 size={15} className="text-[#a6aab1]" /></div><div><div className="flex flex-wrap items-center gap-2"><h2 className="text-[11px] font-semibold">Your agents are ready to get to know your business</h2><span className="rounded border border-accent/20 bg-accent/[.07] px-1.5 py-0.5 text-[8px] uppercase tracking-wide text-accent">Recommended</span></div><p className="mt-1.5 max-w-[550px] text-[10px] leading-relaxed text-muted">Connect your repository and let our Business Analyst build a living profile. Better context means better work from every agent.</p></div></div><button onClick={() => setConnectOpen(true)} className="mt-3 flex w-full shrink-0 items-center justify-center gap-2 rounded-lg border border-[#34373c] bg-[#17191c] px-3 py-2.5 text-[10px] font-medium text-[#e0e1e3] transition hover:border-accent/40 hover:bg-[#1c1d20] sm:mt-0 sm:w-auto"><Github size={14} /> Connect GitHub <ArrowRight size={12} /></button></div>
            <div className="mt-5 flex items-center justify-between text-[9px] text-[#646871]"><span>Ignite Alpha <span className="px-1 text-[#393c41]">·</span> v1.0.0</span><div className="flex items-center gap-3"><button onClick={() => showToast("Help center opened")} className="flex items-center gap-1 hover:text-white"><CircleHelp size={11} /> Help</button><button onClick={() => showToast("Everything is up to date")} className="flex items-center gap-1 hover:text-white"><span className="h-1 w-1 rounded-full bg-emerald" />Status</button></div></div>
          </div>
        </section>
      </div>
      {connectOpen && <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-5">
        <button onClick={() => setConnectOpen(false)} className="absolute inset-0 cursor-default" aria-label="Close repository connection dialog" />
        <section role="dialog" aria-modal="true" aria-labelledby="connect-repo-title" className="relative z-10 w-full max-w-[480px] rounded-t-2xl border border-line bg-[#17110e] p-5 shadow-2xl sm:rounded-2xl sm:p-6">
          <div className="mb-5 flex items-start justify-between gap-4"><div className="flex items-start gap-3"><div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accent/20 bg-accent/[.08]"><Github size={19} className="text-accent" /></div><div><p className="mb-1 text-[9px] font-semibold uppercase tracking-[1.6px] text-accent">REPOSITORY ACCESS</p><h2 id="connect-repo-title" className="text-[17px] font-semibold tracking-tight">Connect GitHub</h2><p className="mt-1.5 text-[11px] leading-relaxed text-muted">Install the Ignite Alpha GitHub App, then choose which repository it can access.</p></div></div><button onClick={() => setConnectOpen(false)} className="rounded-lg p-2 text-muted hover:bg-white/[.06] hover:text-white" aria-label="Close dialog"><X size={16} /></button></div>
          <div className="mb-4 space-y-3"><div className="flex gap-3 rounded-xl border border-line bg-white/[.02] p-3.5"><span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-accent/30 text-[10px] font-semibold text-accent">1</span><div><div className="text-[11px] font-medium">Install the GitHub App</div><div className="mt-1 text-[10px] leading-relaxed text-muted">GitHub will ask you to select an account and repository access.</div></div></div><div className="flex gap-3 rounded-xl border border-line bg-white/[.02] p-3.5"><span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-line text-[10px] font-semibold text-muted">2</span><div><div className="text-[11px] font-medium">Review linked repositories</div><div className="mt-1 text-[10px] leading-relaxed text-muted">The selected repositories are imported when GitHub returns you to this workspace.</div></div></div></div>
          {githubAppConfigured ? <a href="/onboarding" className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-accent px-4 py-3 text-[11px] font-semibold text-[#10151a] transition hover:bg-[#bed9ec]">Continue setup <ArrowRight size={14} /></a> : <div className="rounded-xl border border-amber/20 bg-amber/[.06] p-3.5"><div className="text-[11px] font-medium text-amber">GitHub App setup is required</div><p className="mt-1.5 text-[10px] leading-relaxed text-[#b5a58a]">Set <code className="rounded bg-black/25 px-1 py-0.5 text-[9px]">NEXT_PUBLIC_GITHUB_APP_SLUG</code> to your GitHub App slug to enable installation. No repository access has been granted yet.</p></div>}
          <button onClick={() => setConnectOpen(false)} className="mt-3 min-h-10 w-full rounded-lg px-4 py-2 text-[10px] font-medium text-muted hover:bg-white/[.04] hover:text-white">Cancel</button>
          <Link href="/integrations" onClick={() => setConnectOpen(false)} className="mt-1 flex min-h-10 w-full items-center justify-center rounded-lg border border-line px-4 py-2 text-[10px] font-medium text-[#d6d9de] hover:border-accent/30 hover:text-white">Connect Jarvis voice assistant</Link>
        </section>
      </div>}
      {searchOpen && <div className="fixed inset-0 z-[60] flex items-start justify-center bg-black/65 px-3 pt-[12vh] backdrop-blur-sm sm:px-5">
        <button onClick={() => setSearchOpen(false)} className="absolute inset-0 cursor-default" aria-label="Close command palette" />
        <section role="dialog" aria-modal="true" aria-labelledby="command-palette-title" className="relative z-10 w-full max-w-[560px] overflow-hidden rounded-xl border border-line bg-[#191310] shadow-2xl">
          <h2 id="command-palette-title" className="sr-only">Search and commands</h2>
          <div className="flex items-center gap-3 border-b border-line px-4">
            <Search size={16} className="shrink-0 text-muted" />
            <input autoFocus value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") commands[0]?.action(); }} placeholder="Search pages and actions…" className="h-12 min-w-0 flex-1 bg-transparent text-[13px] text-white outline-none placeholder:text-[#867870]" />
            <button onClick={() => setSearchOpen(false)} className="rounded border border-line px-1.5 py-0.5 text-[9px] text-muted hover:text-white" aria-label="Close command palette">Esc</button>
          </div>
          <div className="max-h-[min(60vh,420px)] overflow-y-auto p-2">
            <div className="px-2 pb-1 pt-2 text-[9px] font-semibold uppercase tracking-[1.5px] text-muted">Workspace</div>
            {commands.length > 0 ? commands.map((command) => <button key={command.label} onClick={command.action} className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition hover:bg-white/[.06] focus-visible:bg-white/[.06]"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-line bg-white/[.025]"><command.icon size={15} className="text-accent" /></span><span className="min-w-0 flex-1"><span className="block text-[11px] font-medium text-white">{command.label}</span><span className="mt-0.5 block text-[10px] text-muted">{command.description}</span></span><ArrowRight size={13} className="shrink-0 text-[#77716d]" /></button>) : <p className="px-3 py-8 text-center text-[11px] text-muted">No pages or actions match “{searchQuery}”.</p>}
          </div>
          <div className="flex items-center justify-between border-t border-line px-4 py-2.5 text-[9px] text-muted"><span>Ignite Alpha command palette</span><span><kbd className="rounded border border-line px-1 py-0.5">↵</kbd> to open <span className="px-1">·</span> <kbd className="rounded border border-line px-1 py-0.5">Esc</kbd> to close</span></div>
        </section>
      </div>}
      {toast && <div role="status" className="fixed bottom-20 left-1/2 z-50 -translate-x-1/2 rounded-lg border border-line bg-[#17191c] px-4 py-2.5 text-[11px] text-white shadow-2xl sm:bottom-6">{toast}</div>}
    </main>
  );
}
