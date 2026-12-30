"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Wrench, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api";
import { Button, Card, Input, Label } from "@/components/ui/primitives";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<{ user: { role: string; ownerStatus?: string } }>("/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      toast.success("Signed in to CampusFix.");
      const role = data.user.role;
      if (data.user.ownerStatus && data.user.ownerStatus !== "APPROVED") router.push("/owner-status");
      else if (role === "SUPER_ADMIN") router.push("/super-admin");
      else if (role === "ORG_ADMIN") router.replace("/manager");
      else if (role === "FACILITY_MANAGER") router.push("/manager");
      else if (role === "TECHNICIAN") router.push("/technician");
      else {
        const qr = new URLSearchParams(window.location.search).get("qr");
        router.push(qr ? "/qr/" + encodeURIComponent(qr) : "/student");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth flex min-h-screen flex-col items-center justify-center bg-gray-50 px-4 py-12">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center">
          <Link href="/" className="inline-flex items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl border-2 bg-limefix text-primary-dark">
              <Wrench className="h-5 w-5" aria-hidden="true" />
            </span>
            <span className="text-xl font-bold text-[#221e2a]">CampusFix</span>
          </Link>
          <p className="mt-2 text-sm text-[#625c70]">Sign in to manage repairs</p>
        </div>

        <Card className="p-6">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="email">Email Address</Label>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="password">Password</Label>
                <Link href="/forgot-password" className="text-xs text-[#613ab7] hover:underline">
                  Forgot password?
                </Link>
              </div>
              <Input
                id="password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
              />
            </div>

            {error && (
              <p
                role="alert"
                className="rounded-md bg-red-50 px-3 py-2 text-xs font-medium text-red-700"
              >
                {error}
              </p>
            )}

            <Button type="submit" disabled={loading} className="w-full">
              {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              Sign In
            </Button>
          </form>

          <p className="mt-4 text-center text-xs text-[#625c70]">
            New student or resident?{" "}
            <Link href="/register" className="font-medium text-[#613ab7] hover:underline">
              Create an account
            </Link>
          </p>
        </Card>

        <Link href="/register-place" className="block text-center text-sm font-semibold text-primary hover:underline">
          Register your PG or campus
        </Link>
      </div>
    </div>
  );
}
