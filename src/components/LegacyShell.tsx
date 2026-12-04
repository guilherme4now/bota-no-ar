import { lazy, Suspense } from "react";
import { ClientOnly } from "@tanstack/react-router";

// The original AtentAI app reads window/localStorage at import time, so it loads only in the browser.
const loadLegacyApp = () => import("@/legacy/LegacyApp");
if (typeof window !== "undefined") {
  void loadLegacyApp();
}
const LegacyApp = lazy(loadLegacyApp);

function InstantSplash() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background text-foreground">
      <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" aria-hidden="true" />
      <span className="text-xs font-medium tracking-wide text-muted-foreground">Carregando AtentAI…</span>
    </div>
  );
}

export function LegacyShell() {
  return (
    <ClientOnly fallback={<InstantSplash />}>
      <Suspense fallback={<InstantSplash />}>
        <LegacyApp />
      </Suspense>
    </ClientOnly>
  );
}
