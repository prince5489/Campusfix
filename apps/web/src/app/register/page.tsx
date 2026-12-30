"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Wrench, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api";
import { Button, Card, Input, Label } from "@/components/ui/primitives";

export default function RegisterPage() {
  const router = useRouter();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [organizationCode, setOrganizationCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const { user } = await apiFetch<{ user: { role: string } }>("/auth/register", {
        method: "POST",
        body: JSON.stringify({
          fullName,
          email,
          password,
          organizationCode: organizationCode.trim() || undefined,
        }),
      });
      toast.success("Account created successfully!");
      router.push(
        user.role === "ORG_ADMIN"
          ? "/admin"
          : user.role === "TECHNICIAN"
            ? "/technician"
            : user.role === "FACILITY_MANAGER"
              ? "/manager"
              : "/student",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Registration failed.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth flex min-h-screen items-center justify-center bg-gray-50 px-4 py-12">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center">
          <Link href="/" className="inline-flex items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl border-2 bg-limefix text-primary-dark">
              <Wrench className="h-5 w-5" aria-hidden="true" />
            </span>
            <span className="text-xl font-bold text-[#221e2a]">CampusFix</span>
          </Link>
          <p className="mt-2 text-sm text-[#625c70]">Join your PG, hostel, institute or shared home</p>
        </div>

        <Card className="p-6">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="fullName">Full Name</Label>
              <Input
                id="fullName"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Rohan Kulkarni"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="email">Email Address</Label>
              <Input
                id="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="password">Password (8+ characters, letters and numbers)</Label>
              <Input
                id="password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="orgCode">Place or invite code</Label>
              <Input
                id="orgCode"
                required
                value={organizationCode}
                onChange={(e) => setOrganizationCode(e.target.value)}
                placeholder="Enter your code"
                autoCapitalize="characters"
              />
              <p className="mt-1 text-xs text-gray-600">
                Ask your owner, warden or institute for a code. A personal email works too.
              </p>
            </div>
            {error && (
              <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-700">
                {error}
              </p>
            )}
            <Button type="submit" disabled={loading} className="w-full">
              {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              Register Account
            </Button>
          </form>
          <p className="mt-4 text-center text-xs text-[#625c70]">
            Already registered?{" "}
            <Link href="/login" className="font-medium text-[#613ab7] hover:underline">
              Log in
            </Link>
          </p>
        </Card>
      </div>
    </div>
  );
}
