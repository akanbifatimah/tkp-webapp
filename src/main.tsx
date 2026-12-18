import "@fontsource-variable/fraunces";
import "@fontsource-variable/fraunces/wght-italic.css";
import "@fontsource-variable/nunito-sans";
import "./styles/globals.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router";
import { Providers } from "./app/providers";
import { router } from "./app/router";
import { env } from "./lib/env";

/**
 * After a new deploy, a tab opened before it still asks for the old page
 * files, which no longer exist. Reload once to pick up the new version
 * (at most once a minute, so a real outage can't loop).
 */
window.addEventListener("vite:preloadError", (e) => {
  const KEY = "tkp-reloaded-for-update";
  let last = 0;
  try {
    last = Number(sessionStorage.getItem(KEY) ?? 0);
  } catch {
    /* storage blocked: still reload once */
  }
  if (Date.now() - last < 60_000) return;
  e.preventDefault();
  try {
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    /* ignore */
  }
  window.location.reload();
});

async function boot() {
  if (env.useMocks) {
    const { startMocks } = await import("./mocks/browser");
    await startMocks();
  }
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <Providers>
        <RouterProvider router={router} />
      </Providers>
    </StrictMode>,
  );
}

void boot();
