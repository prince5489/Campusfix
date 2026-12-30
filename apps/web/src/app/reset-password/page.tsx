"use client";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import Link from "next/link";
import { apiFetch } from "@/lib/api";
import { Button, Card, Label, Input } from "@/components/ui/primitives";

export default function ResetPassword() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = form.get("password");
    if (password !== form.get("confirm")) return setError("The passwords do not match.");
    setBusy(true);
    try {
      await apiFetch("/auth/reset-password", {
        method: "POST",
        body: JSON.stringify({ password, token: window.location.hash.slice(1) }),
      });
      toast.success("Password updated. Sign in with your new password.");
      router.replace("/login");
    } catch {
      setError("Unable to reset your password. Check the password requirements or request a new link.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="auth flex min-h-screen items-center justify-center p-4">
      <Card className="w-full max-w-md p-7">
        <h1 className="text-2xl font-bold">Choose a new password</h1>
        <p className="mt-2 text-sm">Use at least eight characters with letters and numbers.</p>
        <form onSubmit={submit} className="mt-5 gap-3">
          <Label htmlFor="password">New password</Label>
          <Input
            type="password"
            name="password"
            id="password"
            autoComplete="new-password"
            required
            minLength={8}
          />
          <Label htmlFor="confirm">Confirm password</Label>
          <Input
            type="password"
            name="confirm"
            id="confirm"
            autoComplete="new-password"
            required
            minLength={8}
          />
          {error && (
            <p role="alert" className="text-sm text-red-800">
              {error}
            </p>
          )}
          <Button type="submit" disabled={busy}>
            Update password
          </Button>
          <Link href="/forgot-password" className="text-center text-sm text-primary">
            Request a new link
          </Link>
        </form>
      </Card>
    </main>
  );
}
