// Temporary placeholder. FEAT-003 replaces routing with /[locale].
const appName = process.env.NEXT_PUBLIC_APP_NAME ?? "Manejo de Tareas";

export default function HomePage() {
  return (
    <main className="flex min-h-screen items-center justify-center p-8">
      <h1 className="text-2xl font-semibold">{appName}</h1>
    </main>
  );
}
