"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { AgentsView, ReposView, TasksView, type Repo, type Task } from "./views";
import { ArrowUp, Menu, Mic, Plus, Square, Volume2, VolumeX, X } from "lucide-react";

type Plan = { summary: string; steps: string[]; files_to_change: { path: string; reason: string }[]; verification_commands: string[]; risks: string[] };
type Home = { error?: string; org?: { id: string; name: string }; repositories?: Repo[]; profile?: { profile: { value_proposition: string } } | null };
type Approval = { id: string; taskId: string };
type Recognition = { lang: string; onresult: (e: { results: { 0: { transcript: string } }[] }) => void; onend: () => void; onerror: () => void; start(): void; stop(): void };

const GROUPS = [
  { name: "Needs you", match: ["awaiting_approval", "failed"] },
  { name: "In progress", match: ["queued", "running", "approved"] },
  { name: "Finished", match: ["completed", "rejected", "cancelled"] },
];
const STARTERS = ["Analyse this product and who it is for", "Find and fix a broken form on mobile", "Improve the README so a new developer can start"];
const label = (status: string) => ({ awaiting_approval: "Waiting for your approval", queued: "Queued", running: "Working", completed: "Done", failed: "Failed", approved: "Approved, starting" } as Record<string, string>)[status] ?? status;

// A plan you rejected needs nothing more from you.
const groupStatus = (task: Task) => (task.result?.stage === "rejected" ? "rejected" : task.status);

export default function Workspace() {
  const [view, setView] = useState("Chat");
  const [home, setHome] = useState<Home | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [selected, setSelected] = useState("");
  const [repoId, setRepoId] = useState("");
  const [text, setText] = useState("");
  const [mode, setMode] = useState<"auto" | "devbot" | "business_analyst">("auto");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [voice, setVoice] = useState(false);
  const [listening, setListening] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const recognition = useRef<Recognition | null>(null);
  const spoken = useRef("");
  const loading = useRef(false);
  const [signedOut, setSignedOut] = useState(false);
  const [loadError, setLoadError] = useState("");

  const agent = mode !== "auto" ? mode : /^(please )?(analy[sz]e|profile|explain|describe|who)\b/i.test(text.trim()) ? "business_analyst" : "devbot";
  const task = tasks.find((item) => item.id === selected);
  const plan = task?.result?.plan as Plan | undefined;
  const approval = approvals.find((item) => item.taskId === selected);

  const revising = view === "Chat" && task?.result?.stage === "plan_ready" && task.status === "awaiting_approval" && Boolean(plan && approval);
  const active = tasks.some((item) => ["queued", "running", "approved"].includes(item.status));

  const say = useCallback((message: string) => {
    window.speechSynthesis?.cancel();
    window.speechSynthesis?.speak(new SpeechSynthesisUtterance(message));
  }, []);

  // A slow or failed request keeps what is on screen. Only a 401 means you are signed out.
  const load = useCallback(async () => {
    if (loading.current || document.hidden) return;
    loading.current = true;
    let failed = "";
    const get = async (url: string) => {
      try {
        const response = await fetch(url, { cache: "no-store" });
        if (response.status === 401) setSignedOut(true);
        const body = await response.json();
        if (!response.ok) { failed = body.error ?? "Something could not be loaded."; return null; }
        return body;
      } catch {
        failed = "Could not reach the server.";
        return null;
      }
    };
    // One request goes first so an expiring session is renewed once, not three times at once.
    const dashboard = await get("/api/dashboard");
    const [list, pending] = await Promise.all([get("/api/tasks"), get("/api/approvals")]);
    if (dashboard) setSignedOut(false);
    if (dashboard) { setHome(dashboard); setRepoId((current) => current || dashboard.repositories?.[0]?.id || ""); }
    if (list) setTasks(list.tasks);
    if (pending) setApprovals(pending.approvals);
    setLoadError(failed);
    loading.current = false;
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), active ? 3000 : 8000);
    const resume = () => void load();
    document.addEventListener("visibilitychange", resume);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", resume); window.speechSynthesis?.cancel(); };
  }, [load, active]);

  // In voice mode, announce the open request once per status change.
  useEffect(() => {
    const key = task ? `${task.id}:${task.status}` : "";
    if (voice && key && key !== spoken.current) say(plan && task?.status === "awaiting_approval" ? `${plan.summary} Review it on screen to approve.` : label(task!.status));
    spoken.current = key;
  }, [task, plan, voice, say]);

  async function post(url: string, body: unknown) {
    setBusy(true);
    setNote("");
    const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const data = await response?.json().catch(() => ({}));
    setBusy(false);
    if (!response?.ok) { const error = data?.error ?? "Could not reach the server."; setNote(error); if (voice) say(error); return null; }
    await load();
    return data;
  }

  async function send(message: string, as = agent) {
    const prompt = message.trim();
    if (!prompt || busy || !home?.org) return;
    if (!repoId) return setNote("Connect a repository first.");
    if (prompt.split(/\s+/).length < 3) return setNote("Add a little more detail, such as which page or what should change.");
    const data = await post("/api/tasks", { orgId: home.org.id, repositoryId: repoId, agent: as, title: prompt.slice(0, 160), prompt });
    if (data) { setText(""); setSelected(data.task.id); }
  }

  // Ask for a new plan first, so the old one is only dropped once its replacement exists.
  async function revise(feedback: string) {
    const change = feedback.trim();
    if (!change || busy || !home?.org || !task || !plan || !approval) return;
    const repo = home.repositories?.find((item) => item.fullName === task.repository);
    if (!repo) return setNote("The repository for this plan is no longer connected.");
    const prompt = `${(task.prompt ?? task.title).slice(0, 5000)}\n\nRevise this earlier plan: ${plan.summary}\nSteps: ${plan.steps.join("; ").slice(0, 4000)}\nRequested change: ${change.slice(0, 2000)}`;
    const data = await post("/api/tasks", { orgId: home.org.id, repositoryId: repo.id, agent: "devbot", title: change.slice(0, 160), prompt });
    if (!data) return;
    setText("");
    setSelected(data.task.id);
    await post(`/api/approvals/${approval.id}`, { decision: "rejected", comment: "Replaced by a revised plan" });
  }

  const submit = () => void (revising ? revise(text) : send(text));

  function listen() {
    if (listening) return recognition.current?.stop();
    const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
    const Engine = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Engine) return setNote("This browser has no voice input. Try Chrome, Edge or Safari.");
    window.speechSynthesis?.cancel();
    const session = new Engine();
    session.lang = navigator.language;
    // Speech always lands in the box, so you can check it before anything starts.
    session.onresult = (event) => { const heard = event.results[0][0].transcript; setText(heard); if (voice) say(`I heard: ${heard}. Press send to start.`); };
    session.onend = () => setListening(false);
    session.onerror = () => setNote("I could not hear that. Check microphone access and try again.");
    recognition.current = session;
    setListening(true);
    session.start();
  }

  const open = (id: string) => { setView("Chat"); setSelected(id); setDrawer(false); setNote(""); };
  const needs = tasks.filter((item) => GROUPS[0].match.includes(groupStatus(item))).length;

  if (signedOut) return <main className="grid h-dvh place-items-center p-6 text-center"><div><p className="mb-4 text-muted">Your session has ended.</p><Link href="/login" className="rounded-lg bg-accent px-4 py-2 font-semibold text-background">Sign in</Link></div></main>;

  return <main className="flex h-dvh overflow-hidden bg-background text-sm">
    {drawer && <button aria-label="Close menu" onClick={() => setDrawer(false)} className="absolute inset-0 z-10 bg-black/60 md:hidden" />}
    <aside className={`${drawer ? "flex" : "hidden"} absolute inset-y-0 left-0 z-20 w-72 flex-col border-r border-line bg-background md:static md:flex`}>
      <div className="flex items-center justify-between p-4"><strong className="truncate">{home?.org?.name ?? "Ignite Alpha"}</strong><button onClick={() => setDrawer(false)} aria-label="Close list" className="md:hidden"><X size={18} /></button></div>
      <button onClick={() => open("")} className="mx-3 mb-2 flex items-center gap-2 rounded-lg border border-line px-3 py-2"><Plus size={15} />New request</button>
      <div className="mx-3 border-b border-line pb-2">{["Chat", "Tasks", "Repositories", "Agents and bots"].map((name) => <button key={name} onClick={() => { setView(name); setDrawer(false); }} aria-current={view === name ? "page" : undefined} className={`block w-full rounded-lg px-2 py-2 text-left ${view === name ? "bg-surface text-accent" : "hover:bg-surface"}`}>{name}{name === "Tasks" && needs > 0 && <span className="float-right rounded-full bg-amber px-2 text-xs text-background">{needs}</span>}</button>)}</div>
      <nav className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        {GROUPS.map((group) => { const items = tasks.filter((item) => group.match.includes(groupStatus(item))); return items.length > 0 && <section key={group.name} className="mt-4">
          <h2 className="mb-1 px-2 text-xs text-muted">{group.name} ({items.length})</h2>
          {items.map((item) => <button key={item.id} onClick={() => open(item.id)} aria-current={item.id === selected} className={`block w-full truncate rounded-lg px-2 py-2 text-left ${item.id === selected ? "bg-surface" : "hover:bg-surface"}`}>{item.title}</button>)}
        </section>; })}
      </nav>
      <div className="flex gap-4 border-t border-line p-4 text-xs text-muted"><Link href="/onboarding">Repositories</Link><Link href="/integrations">Integrations</Link></div>
    </aside>

    <section className="flex min-w-0 flex-1 flex-col">
      <header className="flex items-center gap-3 border-b border-line px-4 py-3">
        <button onClick={() => setDrawer(true)} aria-label="Show requests" className="relative md:hidden"><Menu size={18} />{needs > 0 && <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-amber" />}</button>
        <select aria-label="Repository" value={repoId} onChange={(e) => setRepoId(e.target.value)} className="min-w-0 max-w-xs rounded-lg bg-surface px-2 py-1.5">
          {home?.repositories?.map((repo) => <option key={repo.id} value={repo.id}>{repo.fullName}</option>)}
        </select>
        <button onClick={() => { setVoice(!voice); window.speechSynthesis?.cancel(); }} aria-pressed={voice} className={`ml-auto flex items-center gap-2 rounded-lg px-3 py-1.5 ${voice ? "bg-accent text-background" : "text-muted"}`}>{voice ? <Volume2 size={15} /> : <VolumeX size={15} />}Read aloud</button>
      </header>

      {loadError && <div role="alert" className="flex items-center justify-between gap-3 border-b border-line bg-surface px-4 py-2 text-amber"><span>{loadError} Retrying automatically.</span><button onClick={() => void load()} className="underline">Retry now</button></div>}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6"><div className="mx-auto max-w-2xl">
        {view === "Tasks" && <TasksView tasks={tasks} open={open} />}
        {view === "Repositories" && <ReposView repos={home?.repositories ?? []} tasks={tasks} ask={(id) => { setRepoId(id); open(""); }} />}
        {view === "Agents and bots" && <AgentsView tasks={tasks} orgId={home?.org?.id} open={open} />}
        {view === "Chat" && !task && <>
          <h1 className="text-2xl font-semibold">{!home ? "Loading your work" : needs ? `${needs} ${needs === 1 ? "request needs" : "requests need"} you` : "What should we work on?"}</h1>
          {home && !home.org && <p className="mt-3 text-muted">You do not have a workspace yet. <Link href="/onboarding" className="text-accent underline">Set one up</Link></p>}
          {home && !home.repositories?.length && <p className="mt-3 text-muted">No repository is connected yet. <Link href="/onboarding" className="text-accent underline">Connect one</Link></p>}
          {home?.profile && <p className="mt-3 leading-relaxed text-muted">{home.profile.profile.value_proposition}</p>}
          <div className="mt-6 divide-y divide-line border-y border-line">{STARTERS.map((starter) => <button key={starter} onClick={() => setText(starter)} className="block w-full py-3 text-left hover:text-accent">{starter}</button>)}</div>
        </>}
        {view === "Chat" && task && <div className="space-y-5">
          <p className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-surface px-4 py-3">{task.title}</p>
          <p role="status" className={task.status === "failed" ? "text-rose" : "text-muted"}>{label(task.status)}{["queued", "running"].includes(task.status) && <span className="pulse-soft">…</span>}</p>
          {task.progress && <ol aria-label="Activity" aria-live="polite" className="space-y-1 border-l border-line pl-4">{task.progress.map((step, index) => <li key={`${step.at}-${index}`} className={index === task.progress!.length - 1 && ["queued", "running", "approved"].includes(task.status) ? "" : "text-muted"}>{step.text}<time className="ml-2 text-xs text-muted">{new Date(step.at).toLocaleTimeString(undefined, { timeStyle: "short" })}</time></li>)}</ol>}
          {task.status === "failed" && <><p>{task.result?.stage === "rejected" ? "You rejected this plan." : String(task.result?.message ?? task.result?.error ?? "No reason was recorded.")}</p><button onClick={() => { setText(task.title); setSelected(""); }} className="rounded-lg border border-line px-3 py-2">Edit and try again</button></>}
          {typeof task.result?.value_proposition === "string" && <p className="leading-relaxed">{task.result.value_proposition}</p>}
          {plan && <article className="overflow-hidden rounded-xl border border-line">
            <p className="p-4 text-base leading-relaxed">{plan.summary}</p>
            <ol className="list-decimal space-y-1 px-8 pb-4 text-muted">{plan.steps.map((step) => <li key={step}>{step}</li>)}</ol>
            <ul className="border-t border-line">{plan.files_to_change.map((file) => <li key={file.path} className="border-b border-line px-4 py-2"><code className="break-all text-accent">{file.path}</code><p className="text-muted">{file.reason}</p></li>)}</ul>
            {plan.risks.length > 0 && <p className="px-4 py-3 text-amber">Risks: {plan.risks.join("; ")}</p>}
            {plan.verification_commands.length > 0 && <p className="break-all px-4 pb-3 text-muted">Checks: {plan.verification_commands.join(", ")}</p>}
            {task.status === "awaiting_approval" && approval && <div className="flex gap-2 border-t border-line bg-surface p-3">
              <button disabled={busy} onClick={() => void post(`/api/approvals/${approval.id}`, { decision: "approved" })} className="rounded-lg bg-accent px-4 py-2 font-semibold text-background disabled:opacity-50">Approve plan</button>
              <button disabled={busy} onClick={() => void post(`/api/approvals/${approval.id}`, { decision: "rejected" })} className="rounded-lg border border-line px-4 py-2">Reject</button>
            </div>}
          </article>}
        </div>}
      </div></div>

      <div className={`px-4 pb-[max(1rem,env(safe-area-inset-bottom))] ${view === "Chat" ? "" : "hidden"}`}><div className="mx-auto max-w-2xl">
        {note && <p role="alert" className="mb-2 text-amber">{note}</p>}
        <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="rounded-2xl border border-line bg-surface p-2 focus-within:border-accent">
          <textarea aria-label="Your request" value={text} rows={2} maxLength={12000} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); } }} placeholder={listening ? "Listening" : revising ? "Reply to change this plan" : "Describe a change, or ask about your product"} className="w-full resize-none bg-transparent px-2 py-1 outline-none" />
          <div className="flex items-center gap-2">
            <select hidden={revising} aria-label="What should happen" value={mode} onChange={(e) => setMode(e.target.value as typeof mode)} className="rounded-lg bg-background px-2 py-1.5 text-xs">
              <option value="auto">Auto: {agent === "devbot" ? "plan a change" : "study the product"}</option>
              <option value="devbot">Plan a change</option><option value="business_analyst">Study the product</option>
            </select>
            <button type="button" onClick={listen} aria-label={listening ? "Stop listening" : "Speak your request"} className={`ml-auto rounded-full p-2 ${listening ? "bg-rose" : "border border-line"}`}>{listening ? <Square size={16} /> : <Mic size={16} />}</button>
            <button type="submit" disabled={busy || !text.trim()} aria-label="Send" className="rounded-full bg-accent p-2 text-background disabled:opacity-40"><ArrowUp size={16} /></button>
          </div>
        </form>
      </div></div>
    </section>
  </main>;
}
