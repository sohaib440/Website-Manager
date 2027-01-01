"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { send, useApi } from "@/lib";
import { Logo } from "@/logo";
import { Button, ErrorNote, Field, Loaded } from "@/ui";

export default function Login() {
  const q = useApi<{ needsSetup: boolean; user: unknown }>("auth/status");
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (q.data?.user) router.replace("/"); }, [q.data, router]);
  return (
    <main className="grid min-h-dvh place-items-center p-4">
      <div className="w-full max-w-sm rounded-xl border border-line bg-card p-6">
        <Logo large />
        <Loaded q={q}>{({ needsSetup }) => (
          <form className="mt-4 space-y-4" onSubmit={async (e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            setBusy(true); setError("");
            try { await send("POST", needsSetup ? "auth/setup" : "auth/login", { email: f.get("email"), password: f.get("password") }); await q.mutate(); router.replace("/"); }
            catch (err) { setError((err as Error).message); setBusy(false); }
          }}>
            <p className="text-muted">{needsSetup ? "Create the administrator account for this installation." : "Log in to continue."}</p>
            <Field label="Email"><input className="input" name="email" type="email" required autoComplete="username" /></Field>
            <Field label="Password" hint={needsSetup ? "At least 10 characters" : undefined}><input className="input" name="password" type="password" required minLength={needsSetup ? 10 : undefined} autoComplete={needsSetup ? "new-password" : "current-password"} /></Field>
            {error && <ErrorNote>{error}</ErrorNote>}
            <Button kind="primary" type="submit" busy={busy} className="w-full py-2">{needsSetup ? "Create account" : "Log in"}</Button>
          </form>
        )}</Loaded>
      </div>
    </main>
  );
}
