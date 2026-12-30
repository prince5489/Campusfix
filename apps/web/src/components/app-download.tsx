"use client";

import { useEffect, useState } from "react";
import { Download } from "lucide-react";

const packageId = "app.mycampusfix.android";

export function AppDownload() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    let active = true;
    const nav = navigator as Navigator & {
      standalone?: boolean;
      getInstalledRelatedApps?: () => Promise<Array<{ id?: string }>>;
    };
    async function detect() {
      const fromApp =
        document.referrer.split("/")[2] === packageId &&
        document.referrer.startsWith("android-app://");
      const display = window.matchMedia(
        "(display-mode: standalone), (display-mode: fullscreen), (display-mode: minimal-ui)",
      );
      try {
        if (fromApp || display.matches)
          sessionStorage.setItem("campusfix-app", "1");
        if (sessionStorage.getItem("campusfix-app")) return;
      } catch {
        /* Storage may be disabled. */
      }
      if (fromApp || nav.standalone || display.matches) return;
      try {
        const installed = await nav.getInstalledRelatedApps?.();
        if (installed?.some((app) => app.id === packageId)) return;
      } catch {
        /* Detection is optional in a regular browser. */
      }
      if (active) setVisible(true);
    }
    void detect();
    return () => {
      active = false;
    };
  }, []);
  if (!visible) return null;
  return (
    <a
      className="app-download"
      href="/CampusFix.apk"
      download="CampusFix.apk"
      aria-label="Download app for Android (APK, 3.5 MB)"
      title="Download CampusFix for Android (APK, 3.5 MB)"
    >
      <Download size={16} aria-hidden="true" />
      <span>Download app</span>
      <span>Android</span>
    </a>
  );
}
