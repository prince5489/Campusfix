"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Wrench, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api";
import { Button, Card, Input, Label } from "@/components/ui/primitives";

const DEMO_ACCOUNTS = [
  { role: "Student", email: "student@campusfix.demo" },
  { role: "Electrical technician", email: "tech.elec@campusfix.demo" },
  { role: "Technician", email: "tech@campusfix.demo" },
  { role: "Facility Manager", email: "manager@campusfix.demo" },
  { role: "Org Admin", email: "admin@campusfix.demo" },
  { role: "Super Admin", email: "superadmin@campusfix.demo" },
];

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
      const data = await apiFetch<{ user: { role: string } }>("/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      toast.success("Signed in to CampusFix.");
      const role = data.user.role;
      if (role === "SUPER_ADMIN") router.push("/super-admin");
      else if (role === "ORG_ADMIN") router.push("/admin");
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

        <Card className="p-4">
          <details>
            <summary className="cursor-pointer text-sm font-semibold">Try a demo account</summary>
            <p className="mt-2 text-xs text-gray-600">Select a role. The project owner’s demo password is required.</p>
            <div className="mt-2 grid gap-1.5">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  onClick={() => {
                    setEmail(acc.email);
                    setPassword("");
                  }}
                  className="flex items-center flex-wrap justify-between gap-1 rounded-xl border border-gray-200 bg-gray-50 px-2.5 py-2.5 text-left text-xs hover:bg-[#eee7ff]"
                >
                  <span className="font-medium text-[#211e29]">{acc.role}</span>
                  <span className="font-mono text-[#625c70]">{acc.email}</span>
                </button>
              ))}
            </div>
          </details>
        </Card>
      </div>
    </div>
  );
}
