"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Check, CircleAlert, LoaderCircle, MessageSquare, ShieldCheck, X } from "lucide-react";

type ApprovalView = {
  id: string;
  status: "pending" | "approved" | "rejected" | "expired";
  requestedAction: unknown;
  taskTitle: string;
  agent: string;
  taskStatus: string;
  createdAt: string;
  expiresAt: string | null;
};

function planFromAction(action: unknown): Record<string, unknown> | null {
  if (typeof action !== "object" || action === null || !("plan" in action)) return null;
  const plan = action.plan;
  return typeof plan === "object" && plan !== null ? plan as Record<string, unknown> : null;
}

function actionRecord(action: unknown): Record<string, unknown> {
  return typeof action === "object" && action !== null ? action as Record<string, unknown> : {};
}

export default function ApprovalDetail({ approvalId }: { approvalId: string }) {
  const [approval, setApproval] = useState<ApprovalView | null>(null);
  const [comment, setComment] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    void fetch(`/api/approvals/${approvalId}`, { cache: "no-store" }).then(async (response) => {
      const payload = await response.json() as { approval?: ApprovalView; error?: string };
      if (!response.ok) throw new Error(payload.error ?? "Could not load approval.");
      if (active) setApproval(payload.approval ?? null);
    }).catch((error: unknown) => {
      if (active) setMessage(error instanceof Error ? error.message : "Could not load approval.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [approvalId]);

  async function decide(decision: "approved" | "rejected") {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/approvals/${approvalId}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ decision, comment }),
      });
      const payload = await response.json() as { status?: string; error?: string };
      if (!response.ok && response.status !== 503) throw new Error(payload.error ?? "Could not save decision.");
      setApproval((current) => current ? { ...current, status: decision } : current);
      setMessage(payload.error ?? (decision === "approved" ? "Plan approved. DevBot is starting the next step." : "Plan rejected."));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save decision.");
    } finally {
      setBusy(false);
    }
  }

  const action = approval ? actionRecord(approval.requestedAction) : {};
  const isMergeApproval = action.type === "merge_pull_request";
  const plan = approval ? planFromAction(approval.requestedAction) : null;
  const steps = Array.isArray(plan?.steps) ? plan.steps.filter((item): item is string => typeof item === "string") : [];
  const files = Array.isArray(plan?.files_to_change) ? plan.files_to_change : [];
  const risks = Array.isArray(plan?.risks) ? plan.risks.filter((item): item is string => typeof item === "string") : [];

  return <main className="min-h-screen bg-background px-4 pb-36 pt-5 text-[#f7f9f9] sm:px-6 sm:pb-10 sm:pt-8">
    <div className="mx-auto max-w-3xl">
      <Link href="/" className="inline-flex min-h-10 items-center gap-2 text-[12px] text-muted hover:text-white"><ArrowLeft size={15} />Back to dashboard</Link>
      <section className="mt-5 overflow-hidden rounded-2xl border border-line bg-surface">
        <header className="border-b border-line px-5 py-5 sm:px-7 sm:py-6">
          <div className="flex flex-wrap items-center gap-2 text-[10px] font-semibold uppercase tracking-[1.5px] text-accent"><ShieldCheck size={13} />Human review</div>
          <h1 className="mt-3 text-xl font-semibold tracking-tight sm:text-2xl">{loading ? "Loading approval…" : approval?.taskTitle ?? "Approval details"}</h1>
          <p className="mt-2 text-[12px] leading-relaxed text-muted">DevBot is asking permission to proceed with this plan. Review the changes before approving.</p>
          {approval && <div className="mt-4 flex flex-wrap gap-2 text-[10px] text-muted"><span className="rounded-full border border-line px-2.5 py-1">{approval.agent}</span><span className="rounded-full border border-line px-2.5 py-1">{approval.status.replaceAll("_", " ")}</span></div>}
        </header>
        {loading ? <div className="flex items-center gap-2 px-5 py-12 text-[12px] text-muted sm:px-7"><LoaderCircle size={15} className="animate-spin" />Loading secure approval…</div> : approval ? <div className="space-y-6 px-5 py-5 sm:px-7 sm:py-6">
          {typeof plan?.summary === "string" && <div><h2 className="text-[11px] font-semibold uppercase tracking-wide text-[#aeb4bc]">Summary</h2><p className="mt-2 text-[13px] leading-relaxed text-white">{plan.summary}</p></div>}
          {steps.length > 0 && <div><h2 className="text-[11px] font-semibold uppercase tracking-wide text-[#aeb4bc]">Implementation plan</h2><ol className="mt-3 space-y-2.5">{steps.map((step, index) => <li key={`${index}-${step}`} className="flex gap-3 text-[12px] leading-relaxed text-[#c9cdd2]"><span className="grid h-5 w-5 shrink-0 place-items-center rounded-full border border-accent/20 bg-accent/[.06] text-[9px] text-accent">{index + 1}</span>{step}</li>)}</ol></div>}
          {files.length > 0 && <div><h2 className="text-[11px] font-semibold uppercase tracking-wide text-[#aeb4bc]">Files to change</h2><div className="mt-3 space-y-2">{files.map((item, index) => {
            const row = typeof item === "object" && item !== null ? item as Record<string, unknown> : {};
            return <div key={`${String(row.path)}-${index}`} className="rounded-lg border border-line bg-black/15 px-3 py-2.5"><code className="break-all text-[11px] text-accent">{String(row.path ?? "Unknown file")}</code><p className="mt-1 text-[11px] leading-relaxed text-muted">{String(row.reason ?? "")}</p></div>;
          })}</div></div>}
          {risks.length > 0 && <div className="rounded-lg border border-amber/20 bg-amber/[.05] p-3.5"><h2 className="flex items-center gap-2 text-[11px] font-semibold text-amber"><CircleAlert size={13} />Risks to review</h2><ul className="mt-2 list-inside list-disc space-y-1 text-[11px] leading-relaxed text-[#c6bba9]">{risks.map((risk, index) => <li key={`${index}-${risk}`}>{risk}</li>)}</ul></div>}
          {typeof plan?.approval_summary === "string" && <p className="border-t border-line pt-4 text-[11px] leading-relaxed text-muted">{plan.approval_summary}</p>}
          {isMergeApproval && <div className="rounded-lg border border-accent/20 bg-accent/[.05] p-4"><h2 className="text-[11px] font-semibold uppercase tracking-wide text-accent">Pull request merge</h2><p className="mt-2 text-[12px] leading-relaxed text-[#c9cdd2]">Review the pull request and its checks on GitHub before approving the merge.</p>{typeof action.url === "string" && <a href={action.url} target="_blank" rel="noreferrer" className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-lg border border-line px-3 text-[11px] font-medium text-white hover:border-accent/40">Open pull request <ArrowLeft size={13} className="rotate-[135deg]" /></a>}</div>}
        </div> : <div className="px-5 py-10 text-[12px] text-rose-300">{message || "Approval not found or you do not have access."}</div>}
      </section>
      {message && approval && <p role="status" className="mt-3 rounded-lg border border-line bg-surface px-4 py-3 text-[11px] text-[#c9cdd2]">{message}</p>}
      {approval?.status === "pending" && <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-[#100b09]/95 px-4 pb-[max(env(safe-area-inset-bottom),12px)] pt-3 backdrop-blur-xl sm:static sm:mt-4 sm:rounded-xl sm:border sm:bg-surface sm:p-4">
        <label htmlFor="approval-comment" className="mb-2 flex items-center gap-1.5 text-[10px] font-medium text-muted"><MessageSquare size={12} />Comment (optional)</label>
        <textarea id="approval-comment" maxLength={4_000} value={comment} onChange={(event) => setComment(event.target.value)} placeholder="Add a note for the agent…" className="min-h-16 w-full resize-y rounded-lg border border-line bg-[#0b0c0e] px-3 py-2.5 text-[12px] text-white outline-none placeholder:text-[#737780] focus:border-accent/50" />
        <div className="mt-3 grid grid-cols-2 gap-2"><button disabled={busy} onClick={() => void decide("rejected")} className="flex min-h-11 items-center justify-center gap-2 rounded-lg border border-rose-400/25 bg-rose-400/[.06] text-[11px] font-semibold text-rose-200 disabled:opacity-50"><X size={14} />Reject</button><button disabled={busy} onClick={() => void decide("approved")} className="flex min-h-11 items-center justify-center gap-2 rounded-lg bg-accent text-[11px] font-semibold text-[#10151a] disabled:opacity-50">{busy ? <LoaderCircle size={14} className="animate-spin" /> : <Check size={14} />}{isMergeApproval ? "Approve merge" : "Approve plan"}</button></div>
      </div>}
      {approval && approval.status !== "pending" && <div className="mt-4 rounded-xl border border-line bg-surface p-4 text-[12px] text-muted">This approval is {approval.status}. No further decision can be made.</div>}
    </div>
  </main>;
}
