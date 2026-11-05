import type { ReactNode } from "react";

// Minimal root layout: <html>/<body> live in [locale]/layout.tsx so the
// `lang` attribute follows the URL locale (design §2.4).
export default function RootLayout({ children }: { children: ReactNode }) {
  return children;
}
