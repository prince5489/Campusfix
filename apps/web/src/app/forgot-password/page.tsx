"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/api";
import { Button, Card, Input, Label } from "@/components/ui/primitives";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState(false);
  const [sent, setSent] = useState(false);

  const [delivery, setDelivery] = useState<"checking" | "simulation" | "smtp" | "offline">("checking");
  useEffect(() => {
    apiFetch<{ emailMode: "simulation" | "smtp" }>("/health")
      .then(({ emailMode }) => setDelivery(emailMode))
      .catch(() => setDelivery("offline"));
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(false);
    try {
      await apiFetch("/auth/forgot-password", {
        method: "POST",
        body: JSON.stringify({ email }),
      });
      setSent(true);
    } catch {
      setError(true);
    }
  }

  return (
    <div className="auth flex min-h-screen items-center justify-center bg-gray-50 px-4">
      <Card className="w-full max-w-md p-6">
        <h1 className="text-lg font-bold text-[#221e2a]">Reset Password</h1>
        <p className="mt-1 text-sm text-[#625c70]">
          {delivery === "checking" && "Checking email availability…"}
          {delivery === "offline" && "Could not reach the server. Refresh to try again."}
          {delivery === "simulation" && "Password reset emails are unavailable on this demo. Contact your place manager for help."}
          {delivery === "smtp" && "Enter your registered email address to request a password reset link."}
        </p>
        {error && <p role="alert">Could not request a reset. Please try again.</p>}
        {delivery === "smtp" && (sent ? (
          <div className="mt-4 rounded-md bg-emerald-50 p-3 text-sm text-emerald-800">
            If an account exists for that email, the reset request has been recorded.
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-4 space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="fp-email">Email</Label>
              <Input
                id="fp-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <Button type="submit" className="w-full">
              Send Reset Instructions
            </Button>
          </form>
        ))}
        <Link href="/login" className="mt-4 block text-center text-xs text-[#613ab7] hover:underline">
          Back to login
        </Link>
      </Card>
    </div>
  );
}
