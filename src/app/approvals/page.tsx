"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, LoaderCircle, ShieldCheck } from "lucide-react";

type PendingApproval = {
  id: string;
  status: string;
  taskTitle: string;
  agent: string;
  createdAt: string;
};

export default function ApprovalsPage() {
  const [items, setItems] = useState<PendingApproval[]>([]);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    void fetch("/api/approvals", { cache: "no-store" }).then(async (response) => {
      const payload = await response.json() as { approvals?: PendingApproval[]; error?: string };
      if (!response.ok) throw new Error(payload.error ?? "Could not load approvals.");
      if (active) setItems(payload.approvals ?? []);
    }).catch((error: unknown) => {
      if (active) setMessage(error instanceof Error ? error.message : "Could not load approvals.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  return <main className="min-h-screen bg-background px-4 py-6 text-white sm:px-8 sm:py-9">
    <div className="mx-auto max-w-3xl">
      <Link href="/" className="text-[11px] text-muted hover:text-white">← Dashboard</Link>
      <div className="mt-5 flex items-center gap-3"><div className="grid h-10 w-10 place-items-center rounded-xl border border-amber/20 bg-amber/[.06] text-amber"><ShieldCheck size={18} /></div><div><p className="text-[9px] font-semibold uppercase tracking-[1.5px] text-accent">Human in the loop</p><h1 className="mt-1 text-xl font-semibold">Approvals</h1></div></div>
      <p className="mt-3 text-[12px] text-muted">Review plans and merge requests before an agent takes the next action.</p>
      <section className="mt-6 overflow-hidden rounded-xl border border-line bg-surface">
        {loading ? <div className="flex items-center gap-2 p-6 text-[12px] text-muted"><LoaderCircle size={14} className="animate-spin" />Loading approvals…</div> : items.length === 0 ? <div className="p-8 text-center"><ShieldCheck size={20} className="mx-auto text-emerald" /><h2 className="mt-3 text-[13px] font-medium">Nothing needs your review</h2><p className="mt-1 text-[11px] text-muted">New agent plans and pull requests will appear here.</p></div> : <div className="divide-y divide-line">{items.map((item) => <Link key={item.id} href={`/approvals/${item.id}`} className="flex min-h-20 items-center gap-3 px-4 py-4 transition hover:bg-white/[.025] sm:px-5"><span className="h-2 w-2 shrink-0 rounded-full bg-amber shadow-[0_0_8px_rgba(245,176,65,.45)]" /><span className="min-w-0 flex-1"><span className="block truncate text-[12px] font-semibold">{item.taskTitle}</span><span className="mt-1 block text-[10px] text-muted">{item.agent} · {new Date(item.createdAt).toLocaleString()}</span></span><span className="hidden rounded-full border border-amber/20 bg-amber/[.06] px-2 py-1 text-[9px] text-amber sm:inline">Review required</span><ArrowRight size={14} className="shrink-0 text-muted" /></Link>)}</div>}
      </section>
      {message && <p role="status" className="mt-3 rounded-lg border border-line bg-surface p-3 text-[11px] text-rose-200">{message}</p>}
    </div>
  </main>;
}
