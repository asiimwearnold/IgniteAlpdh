"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { ArrowUp, Mic, Square, Volume2, VolumeX } from "lucide-react";

type Task = { id: string; title: string; agent: string; status: string; result: unknown; repository: string | null };
type Data = { org?: { id: string }; repositories?: { id: string; fullName: string }[] };
type Recognition = { lang: string; onresult: (e: { results: { 0: { transcript: string } }[] }) => void; onend: () => void; onerror: (e: { error: string }) => void; start(): void; stop(): void };

const finished = ["completed", "failed", "awaiting_approval"];

function describe(task: Task) {
  const result = (task.result ?? {}) as Record<string, unknown>;
  if (task.status === "failed") return `That failed. ${typeof result.error === "string" ? result.error : ""}`;
  if (task.status === "awaiting_approval") return "I have a plan ready. Please review it in Approvals.";
  if (task.status === "completed") return String(result.value_proposition ?? result.summary ?? "Done. Open Tasks for the details.");
  return task.status === "queued" ? "Queued. I’ll start shortly." : "Working on it…";
}

export default function ChatPage() {
  const [data, setData] = useState<Data>({});
  const [tasks, setTasks] = useState<Task[]>([]);
  const [repoId, setRepoId] = useState("");
  const [text, setText] = useState("");
  const [notice, setNotice] = useState("");
  const [voice, setVoice] = useState(false);
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(false);
  const recognition = useRef<Recognition | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const seen = useRef<Map<string, string> | null>(null);

  const speak = useCallback((message: string) => {
    window.speechSynthesis?.cancel();
    window.speechSynthesis?.speak(new SpeechSynthesisUtterance(message));
  }, []);

  const load = useCallback(async () => {
    const response = await fetch("/api/tasks", { cache: "no-store" });
    const body = await response.json();
    if (!response.ok) return setNotice(body.error);
    setTasks([...body.tasks].reverse().slice(-30));
  }, []);

  useEffect(() => {
    void fetch("/api/dashboard", { cache: "no-store" }).then((r) => r.json()).then((body: Data) => { setData(body); setRepoId(body.repositories?.[0]?.id ?? ""); });
    void load();
    const timer = window.setInterval(() => void load(), 5000);
    return () => { window.clearInterval(timer); window.speechSynthesis?.cancel(); };
  }, [load]);

  // Read out a task's answer once, when it changes during this visit.
  useEffect(() => {
    if (voice && seen.current) for (const task of tasks) if (finished.includes(task.status) && seen.current.get(task.id) !== task.status) speak(describe(task));
    if (tasks.length) seen.current = new Map(tasks.map((task) => [task.id, task.status]));
  }, [tasks, voice, speak]);

  useEffect(() => { end.current?.scrollIntoView(); }, [tasks.length, notice]);

  async function send(message: string) {
    const prompt = message.trim();
    if (!prompt || busy) return;
    const reply = (value: string) => { setNotice(value); if (voice) speak(value); };
    if (prompt.split(/\s+/).length < 3 && !/analy[sz]e/i.test(prompt)) return reply("Tell me what to do, for example: analyse this repository, or fix the login page layout.");
    if (!data.org || !repoId) return reply("Connect a repository first.");
    setBusy(true);
    setNotice("");
    const agent = /^(please )?(analy[sz]e|profile)\b/i.test(prompt) ? "business_analyst" : "devbot";
    const response = await fetch("/api/tasks", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ orgId: data.org.id, repositoryId: repoId, agent, title: prompt.slice(0, 160), prompt }),
    }).catch(() => null);
    const body = await response?.json().catch(() => ({}));
    setBusy(false);
    if (!response?.ok) return reply(body?.error ?? "I could not reach the server.");
    setText("");
    void load();
  }

  function listen() {
    if (listening) return recognition.current?.stop();
    const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
    const Engine = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Engine) return setNotice("Voice input is not supported in this browser. Try Chrome, Edge or Safari.");
    window.speechSynthesis?.cancel();
    const session = new Engine();
    session.lang = navigator.language;
    // In voice mode a spoken prompt is sent directly; otherwise it fills the box for editing.
    session.onresult = (event) => { const heard = event.results[0][0].transcript; if (voice) void send(heard); else setText(heard); };
    session.onend = () => setListening(false);
    session.onerror = (event) => setNotice(`Voice input failed: ${event.error}`);
    recognition.current = session;
    setListening(true);
    session.start();
  }

  return <main className="flex h-dvh flex-col bg-background text-[#f3f4f5]">
    <header className="flex items-center gap-3 border-b border-line px-4 py-3 text-[12px]">
      <Link href="/" className="text-muted">← Dashboard</Link>
      <select aria-label="Repository" value={repoId} onChange={(e) => setRepoId(e.target.value)} className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-2 py-2">
        {data.repositories?.map((repo) => <option key={repo.id} value={repo.id}>{repo.fullName}</option>)}
        {!data.repositories?.length && <option value="">No repository connected</option>}
      </select>
      <button onClick={() => { setVoice(!voice); window.speechSynthesis?.cancel(); }} aria-pressed={voice} className="flex items-center gap-1.5 rounded-lg border border-line px-3 py-2">{voice ? <Volume2 size={14} /> : <VolumeX size={14} />}Voice mode</button>
    </header>
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5" aria-live="polite">
      <div className="mx-auto max-w-2xl space-y-3 text-[13px]">
        {!tasks.length && <p className="text-center text-muted">Ask me to analyse your repository or make a change.</p>}
        {tasks.map((task) => <div key={task.id} className="space-y-2">
          <p className="ml-auto w-fit max-w-[85%] rounded-2xl bg-accent px-4 py-2.5 text-[#10151a]">{task.title}</p>
          <div className="w-fit max-w-[85%] rounded-2xl border border-line bg-surface px-4 py-2.5">{describe(task)}
            {task.status === "awaiting_approval" && <Link href="/approvals" className="mt-1 block text-accent">Review plan</Link>}
            <span className="mt-1 block text-[10px] text-muted">{task.agent} · {task.repository}</span></div>
        </div>)}
        {notice && <p role="status" className="rounded-2xl border border-line px-4 py-2.5">{notice}</p>}
        <div ref={end} />
      </div>
    </div>
    <form onSubmit={(e: FormEvent) => { e.preventDefault(); void send(text); }} className="border-t border-line p-3 pb-[max(.75rem,env(safe-area-inset-bottom))]">
      <div className="mx-auto flex max-w-2xl gap-2">
        <button type="button" onClick={listen} aria-label={listening ? "Stop listening" : "Speak a prompt"} className={`rounded-xl border border-line px-3 ${listening ? "bg-red-600" : ""}`}>{listening ? <Square size={16} /> : <Mic size={16} />}</button>
        <input value={text} onChange={(e) => setText(e.target.value)} maxLength={12000} placeholder={listening ? "Listening…" : "Message Ignite Alpha"} className="min-w-0 flex-1 rounded-xl border border-line bg-surface px-4 py-3 text-[13px] outline-none" />
        <button type="submit" disabled={busy || !text.trim()} aria-label="Send" className="rounded-xl bg-accent px-4 text-[#10151a] disabled:opacity-40"><ArrowUp size={16} /></button>
      </div>
    </form>
  </main>;
}
