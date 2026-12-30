"use client";

import { useEffect, useState, type ReactNode } from "react";
import { PlacePicker } from "./place-picker";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  Wrench as BrandIcon,
  ClipboardList,
  Wrench,
  BarChart3,
  QrCode,
  ShieldCheck,
  Bell,
  LogOut,
  Menu,
  X,
  PlusCircle,
} from "lucide-react";
import { toast } from "sonner";
import { API_BASE, apiFetch, cn } from "@/lib/api";
import { Badge, Button } from "@/components/ui/primitives";

export interface CurrentUser {
  id: string;
  email: string;
  fullName: string;
  role: "STUDENT" | "TECHNICIAN" | "FACILITY_MANAGER" | "ORG_ADMIN" | "SUPER_ADMIN";
  isPlatformAdmin: boolean;
  hasOwnerRequest?: boolean;
  places?: Array<{ id: string; name: string; city: string | null }>;
  organization: { id: string; name: string; slug: string; joinCode: string; status: string } | null;
}

const NAV_BY_ROLE: Record<
  string,
  Array<{ href: string; label: string; icon: React.ComponentType<{ className?: string }> }>
> = {
  STUDENT: [
    { href: "/student", label: "My Complaints", icon: ClipboardList },
    { href: "/student/report", label: "Report an Issue", icon: PlusCircle },
    { href: "/public-dashboard", label: "Public dashboard", icon: BarChart3 },
  ],
  TECHNICIAN: [
    { href: "/technician", label: "Assigned Work", icon: Wrench },
    { href: "/public-dashboard", label: "Public dashboard", icon: BarChart3 },
  ],
  FACILITY_MANAGER: [
    { href: "/manager", label: "Overview", icon: BarChart3 },
    { href: "/admin", label: "Place setup", icon: QrCode },
    { href: "/public-dashboard", label: "Public dashboard", icon: Building2 },
  ],
  ORG_ADMIN: [
    { href: "/manager", label: "Overview", icon: BarChart3 },
    { href: "/admin", label: "Place setup", icon: QrCode },
    { href: "/public-dashboard", label: "Public dashboard", icon: Building2 },
  ],
  SUPER_ADMIN: [
    { href: "/super-admin", label: "Platform Admin", icon: ShieldCheck },
    { href: "/manager", label: "Operations View", icon: BarChart3 },
    { href: "/admin", label: "Org Locations & QR", icon: QrCode },
  ],
};

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const qc = useQueryClient();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  const meQuery = useQuery<{ user: CurrentUser }>({
    queryKey: ["me"],
    queryFn: () => apiFetch<{ user: CurrentUser }>("/auth/me"),
    retry: false,
  });

  const notifQuery = useQuery<{
    unreadCount: number;
    items: Array<{
      id: string;
      title: string;
      body: string;
      readAt: string | null;
      ticketId: string | null;
    }>;
  }>({
    queryKey: ["notifications"],
    queryFn: () => apiFetch("/notifications"),
    enabled: Boolean(meQuery.data?.user),
  });

  useEffect(() => {
    if (!notifOpen && !sidebarOpen) return;
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSidebarOpen(false);
        setNotifOpen(false);
      }
    };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [notifOpen, sidebarOpen]);

  // Live SSE notification subscription
  useEffect(() => {
    if (!meQuery.data?.user) return;
    const es = new EventSource(`${API_BASE}/events/stream`, { withCredentials: true });
    es.addEventListener("notification", (evt) => {
      try {
        const data = JSON.parse((evt as MessageEvent).data) as { title: string; body: string };
        toast.info(data.title, { description: data.body });
        qc.invalidateQueries({ queryKey: ["notifications"] });
        qc.invalidateQueries({ queryKey: ["tickets"] });
        qc.invalidateQueries({ queryKey: ["ticket"] });
        qc.invalidateQueries({ queryKey: ["manager-analytics"] });
        qc.invalidateQueries({queryKey:["availability"]});
      } catch {
        // ignore malformed frames
      }
    });
    return () => es.close();
  }, [meQuery.data?.user, qc]);

  useEffect(() => {
    if (meQuery.isError && (meQuery.error as Error & { status?: number }).status === 401) {
      router.replace("/login");
    }
  }, [meQuery.isError, meQuery.error, router]);

  async function handleLogout() {
    try {
      await apiFetch("/auth/logout", { method: "POST" });
    } catch {
      toast.error("Unable to sign out. Check your connection and try again.");
      return;
    }
    qc.clear();
    router.push("/login");
  }

  async function openNotification(id: string, readAt: string | null) {
    setNotifOpen(false);
    if (readAt) return;
    try {
      await apiFetch("/notifications/" + id + "/read", { method: "PATCH" });
      await qc.invalidateQueries({ queryKey: ["notifications"] });
    } catch {
      toast.error("Could not mark the update as read.");
    }
  }
  async function markAllRead() {
    try {
      await apiFetch("/notifications/read-all", { method: "PATCH" });
    } catch {
      toast.error("Could not mark updates as read.");
      return;
    }
    qc.invalidateQueries({ queryKey: ["notifications"] });
  }

  const user = meQuery.data?.user;
  const navItems = user ? (NAV_BY_ROLE[user.role] ?? NAV_BY_ROLE.STUDENT!) : [];

  return (
    <div className="flex min-h-screen bg-gray-50">
      {sidebarOpen && (
        <button
          aria-label="Dismiss menu"
          className="fixed inset-0 z-35 bg-black/30 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 w-64 border-r border-[#e1ddea] bg-white transition-transform shrink-0 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0",
          sidebarOpen ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex h-16 items-center justify-between border-b border-[#e1ddea] px-5">
          <Link href="/" className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl border-2 bg-limefix text-primary-dark">
              <BrandIcon className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="text-xl font-bold tracking-tight text-[#221e2a]">CampusFix</span>
          </Link>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="text-gray-500 lg:hidden"
            aria-label="Close navigation"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="space-y-1 p-3" aria-label="Dashboard navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                aria-current={active ? "page" : undefined}
                key={item.href}
                href={item.href}
                onClick={() => setSidebarOpen(false)}
                className={cn(
                  "flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium transition-colors",
                  active ? "bg-primary-soft text-primary" : "text-gray-700 hover:bg-gray-100",
                )}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {item.label}
              </Link>
            );
          })}
        </nav>

        {user && (
          <div className="absolute inset-x-0 bottom-0 border-t border-[#e1ddea] bg-white p-4">
            <p className="truncate text-sm font-semibold text-[#211e29]">{user.fullName}</p>
            <p className="truncate text-xs text-[#625c70]">
              {user.organization?.name ?? "No organization"}
            </p>
            <div className="mt-2 flex items-center justify-between">
              <Badge tone="blue">{user.role.replace(/_/g, " ")}</Badge>
              <Button variant="ghost" size="sm" onClick={handleLogout}>
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                Logout
              </Button>
            </div>
          </div>
        )}
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-[#e1ddea] bg-white px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="text-gray-600 lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            {user?.role === "STUDENT" ? (
              <PlacePicker user={user} />
            ) : (
              <span className="line-clamp-2 text-sm font-medium text-[#625c70]">
                {user?.organization?.name ?? "CampusFix"}
              </span>
            )}
          </div>

          <div className="relative">
            <Button
              variant="secondary"
              size="sm"
              aria-expanded={notifOpen}
              onClick={() => setNotifOpen((o) => !o)}
            >
              <Bell className="h-4 w-4" aria-hidden="true" />
              <span className="sr-only sm:not-sr-only">Notifications</span>
              {(notifQuery.data?.unreadCount ?? 0) > 0 && (
                <span className="ml-1 rounded-full bg-[#b2301d] px-1.5 py-0.5 text-[10px] font-bold text-white">
                  {notifQuery.data?.unreadCount}
                </span>
              )}
            </Button>

            {notifOpen && (
              <div className="absolute right-0 mt-2 w-80 max-w-[90vw] rounded-lg border border-[#e1ddea] bg-white p-3 shadow-lg">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#211e29]">Updates</span>
                  <button
                    type="button"
                    onClick={markAllRead}
                    className="text-xs font-medium text-[#613ab7] hover:underline"
                  >
                    Mark all read
                  </button>
                </div>
                <div className="max-h-72 space-y-2 overflow-y-auto">
                  {(notifQuery.data?.items ?? []).length === 0 ? (
                    <p className="py-4 text-center text-xs text-[#625c70]">No notifications yet.</p>
                  ) : (
                    notifQuery.data?.items.map((n) => (
                      <div
                        key={n.id}
                        className={cn(
                          "rounded-md border p-2 text-xs",
                          n.readAt ? "border-gray-100 bg-white" : "border-blue-100 bg-[#eee7ff]",
                        )}
                      >
                        <p className="font-semibold text-[#211e29]">
                          {n.ticketId ? (
                            <Link
                              className="text-primary hover:underline"
                              onClick={() => void openNotification(n.id, n.readAt)}
                              href={"/tickets/" + n.ticketId}
                            >
                              {n.title}
                            </Link>
                          ) : (
                            n.title
                          )}
                        </p>
                        <p className="mt-0.5 text-[#625c70]">{n.body}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
