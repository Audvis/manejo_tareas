import { Skeleton } from "@/components/ui/skeleton";

// VIEW-8: loading.tsx skeletons, shaped like the page they replace.

export function PageSkeleton() {
  return (
    <div
      className="mx-auto grid w-full max-w-6xl gap-6 px-4 py-6 sm:px-6"
      aria-busy
    >
      <Skeleton className="h-8 w-56" />
      <div className="grid gap-4 md:grid-cols-2">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-40" />
        ))}
      </div>
    </div>
  );
}

export function BoardSkeleton() {
  return (
    <div className="grid gap-4 px-4 pt-6 sm:px-6" aria-busy>
      <Skeleton className="h-5 w-40" />
      <Skeleton className="h-8 w-64" />
      <Skeleton className="h-9 w-72" />
      <div className="flex gap-3 overflow-hidden">
        {Array.from({ length: 4 }, (_, col) => (
          <div
            key={col}
            className="grid w-72 shrink-0 content-start gap-2 rounded-3xl glass p-2 sm:w-80"
          >
            <Skeleton className="h-4 w-24" />
            {Array.from({ length: 4 - (col % 3) }, (_, i) => (
              <Skeleton key={i} className="h-20 bg-white/50 dark:bg-white/5" />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function ListSkeleton() {
  return (
    <div className="grid gap-4 px-4 pt-6 sm:px-6" aria-busy>
      <Skeleton className="h-8 w-64" />
      <div className="flex flex-wrap gap-2">
        {Array.from({ length: 7 }, (_, i) => (
          <Skeleton key={i} className="h-8 w-24" />
        ))}
      </div>
      <div className="grid gap-1 rounded-lg border p-2">
        {Array.from({ length: 10 }, (_, i) => (
          <Skeleton key={i} className="h-9" />
        ))}
      </div>
    </div>
  );
}

export function DetailSkeleton() {
  return (
    <div
      className="mx-auto grid w-full max-w-6xl gap-6 px-4 py-6 sm:px-6"
      aria-busy
    >
      <Skeleton className="h-4 w-64" />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="grid content-start gap-4">
          <Skeleton className="h-9 w-3/4" />
          <Skeleton className="h-32" />
          <Skeleton className="h-48" />
        </div>
        <Skeleton className="h-96" />
      </div>
    </div>
  );
}

export function FormSkeleton() {
  return (
    <div
      className="mx-auto grid w-full max-w-3xl gap-4 px-4 py-6 sm:px-6"
      aria-busy
    >
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-9 w-72" />
      <Skeleton className="h-64" />
    </div>
  );
}
