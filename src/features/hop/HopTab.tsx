import type { ReactNode } from "react";
import { Navigate } from "react-router";
import { tabAllowed } from "./HopLayout";
import { useHop } from "./hop-ui";

/** A 168HOP tab the caller's roster roles don't allow goes back to My schedule. */
export function HopTab({ path, children }: { path: string; children: ReactNode }) {
  const { has } = useHop();
  return tabAllowed(path, has) ? children : <Navigate to="/hop" replace />;
}
