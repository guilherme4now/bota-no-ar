import { lazy, Suspense } from "react";
import { ClientOnly } from "@tanstack/react-router";

// The original AtentAI app reads window/localStorage at import time, so it loads only in the browser.
const LegacyApp = lazy(() => import("@/legacy/LegacyApp"));

export function LegacyShell() {
  return (
    <ClientOnly fallback={<div className="min-h-screen bg-background" />}>
      <Suspense fallback={<div className="min-h-screen bg-background" />}>
        <LegacyApp />
      </Suspense>
    </ClientOnly>
  );
}
