"use client";

import { FormEvent, useState } from "react";
import { ArrowRight, Github, Mail } from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";

function getErrorStatus(error: unknown): number | undefined {
  if (typeof error !== "object" || error === null || !("status" in error)) return undefined;
  return typeof error.status === "number" ? error.status : undefined;
}

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function sendMagicLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const supabase = createSupabaseBrowserClient();
      const requestedNext = new URLSearchParams(window.location.search).get("next");
      const next = requestedNext?.startsWith("/") && !requestedNext.startsWith("//") ? requestedNext : "/onboarding";
      const { error } = await supabase.auth.signInWithOtp({
        email,
        options: { emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}` },
      });
      if (error) throw error;
      setMessage("Check your inbox. Your secure sign-in link is on its way.");
    } catch (error) {
      if (getErrorStatus(error) === 429) {
        setMessage("Supabase has temporarily rate-limited sign-in emails. Wait before trying again, and check your inbox and spam folder for a link from an earlier attempt.");
      } else {
        setMessage("We couldn’t send your sign-in link. Check your Supabase Auth email settings and try again.");
      }
    } finally {
      setBusy(false);
    }
  }

  return <main className="grid min-h-screen place-items-center bg-background px-4 py-10 text-[#f7f9f9]">
    <section className="w-full max-w-[410px] rounded-2xl border border-line bg-surface p-6 shadow-2xl sm:p-8">
      <div className="mb-8 flex items-center gap-3"><div className="grid h-9 w-9 place-items-center rounded-xl bg-accent text-[19px] font-black italic text-[#10151a]">i</div><span className="text-[15px] font-semibold">ignite<span className="text-accent">alpha</span></span></div>
      <div className="mb-6"><p className="mb-2 text-[9px] font-semibold uppercase tracking-[1.7px] text-accent">MISSION CONTROL ACCESS</p><h1 className="text-[25px] font-semibold tracking-tight">Sign in to your workspace</h1><p className="mt-2 text-[12px] leading-relaxed text-muted">We’ll email you a secure sign-in link. No password needed.</p></div>
      <form onSubmit={sendMagicLink} className="space-y-3.5">
        <label htmlFor="email" className="block text-[10px] font-medium text-[#c9cdd2]">Work email</label>
        <div className="flex h-11 items-center gap-2.5 rounded-lg border border-line bg-[#100b09] px-3 focus-within:border-accent/60"><Mail size={15} className="text-muted" /><input id="email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@company.com" className="h-full min-w-0 flex-1 bg-transparent text-[12px] text-white outline-none placeholder:text-[#786b63]" /></div>
        <button type="submit" disabled={busy} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-accent px-4 text-[11px] font-semibold text-[#10151a] transition hover:bg-[#bed9ec] disabled:cursor-wait disabled:opacity-60">{busy ? "Sending link…" : "Continue with email"}<ArrowRight size={14} /></button>
        {message && <p role="status" className="rounded-lg border border-line bg-white/[.025] p-3 text-[10px] leading-relaxed text-[#aeb4bc]">{message}</p>}
      </form>
      <div className="my-5 flex items-center gap-3 text-[9px] text-[#626871]"><span className="h-px flex-1 bg-line" />NEXT STEP<span className="h-px flex-1 bg-line" /></div>
      <div className="flex items-center gap-2 rounded-lg border border-line bg-white/[.02] p-3 text-[10px] text-muted"><Github size={14} />Connect your GitHub App after your account is verified.</div>
      <p className="mt-6 text-center text-[9px] leading-relaxed text-[#666c75]">By continuing, you’ll create an account if this email is new to Ignite Alpha.</p>
    </section>
  </main>;
}
