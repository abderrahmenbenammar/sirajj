export default function Loading() {
  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 animate-pulse" aria-busy="true">
      <div className="h-8 w-56 rounded-xl bg-gray-200 dark:bg-gray-800 mb-3" />
      <div className="h-4 w-80 max-w-full rounded-lg bg-gray-200/70 dark:bg-gray-800/70 mb-8" />
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="rounded-2xl border border-gray-200/70 dark:border-gray-800 bg-white dark:bg-gray-900 overflow-hidden">
            <div className="aspect-video bg-gray-200 dark:bg-gray-800" />
            <div className="p-4 space-y-3">
              <div className="h-5 w-3/4 rounded-lg bg-gray-200 dark:bg-gray-800" />
              <div className="h-4 w-1/2 rounded-lg bg-gray-200/70 dark:bg-gray-800/70" />
              <div className="h-4 w-full rounded-lg bg-gray-200/60 dark:bg-gray-800/60" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}