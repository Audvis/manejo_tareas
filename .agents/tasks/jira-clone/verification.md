# Verification log

## FEAT-001

Environment: Windows, PowerShell, Node 22.23.4, npm 10.9.9. `.env.local` copied from `.env.example` (placeholders). Docker not running (not needed).

| Command | Result |
|---|---|
| `npm run typecheck` (`tsc --noEmit`) | exit 0, no errors (run before and after `next build`) |
| `npm run lint` (`eslint .`) | exit 0, no problems |
| `npm run format:check` (`prettier --check .`) | exit 0, "All matched files use Prettier code style!" |
| `npm test` (`vitest run --passWithNoTests`) | exit 0, "No test files found, exiting with code 0" (vitest 5.1.0) |
| `npm run build` (`next build`) | exit 0. Next.js 16.4.5 (Turbopack), "Environments: .env.local", compiled in 4.2 s, TypeScript passed, static routes `/` and `/_not-found` |
| `git check-ignore -v .env.local` | ignored by `.gitignore:26:.env*` |
| `git status --short` after commit | no `.env.local`, `.next`, `node_modules`, or `next-env.d.ts` listed |

ESLint rule spot checks (`npx eslint --stdin --stdin-filename <path>`, nothing written to disk):
- `src/server/actions/x.ts` importing `@/lib/supabase/admin`, `../supabase/admin`, `@/server/db/bootstrap`: all rejected by `no-restricted-imports`.
- `src/server/mcp/auth.ts` importing `@/server/db/bootstrap`: allowed.
- `src/lib/domain/x.ts` importing `next/headers`, `@/server/log`, `@supabase/ssr`: all rejected.
- `src/app/x/page.tsx` with `<p>Hola mundo</p>`: rejected by `i18next/no-literal-string`.

Dependency pins in `package.json`: `"@modelcontextprotocol/sdk": "1.26.0"`, `"mcp-handler": "1.1.0"` (exact, no `^`), `"zod": "^4.6.7"`.
