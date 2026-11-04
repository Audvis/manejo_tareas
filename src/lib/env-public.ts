// Client-safe NEXT_PUBLIC_* values. Each variable is referenced literally so
// Next.js inlines it into the browser bundle. Server code validates the same
// variables in src/server/env.ts.

const maxMb = Number(process.env.NEXT_PUBLIC_ATTACHMENT_MAX_MB);

export const publicEnv = {
  appUrl: process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
  appName: process.env.NEXT_PUBLIC_APP_NAME || "Manejo de Tareas",
  appLogoUrl: process.env.NEXT_PUBLIC_APP_LOGO_URL || null,
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
  attachmentMaxMb:
    Number.isInteger(maxMb) && maxMb >= 1 && maxMb <= 50 ? maxMb : 25,
} as const;
