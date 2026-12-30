import type { Metadata, Viewport } from "next";
import { Toaster } from "sonner";
import { Providers } from "@/components/providers";
import "./globals.css";


export const metadata: Metadata = {
  title: "CampusFix — Repairs for student living",
  description:
    "Report and track repairs in PGs, hostels, institutes and shared student housing.",
  manifest: "/manifest.json",
};

export const viewport: Viewport = {
  themeColor: "#d7cbff",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen bg-gray-50 text-gray-900">
        <Providers>
          {children}
          <Toaster position="top-right" richColors closeButton />
        </Providers>
      </body>
    </html>
  );
}
