export default function Loading() {
  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 animate-pulse" aria-busy="true">
      <div className="h-5 w-40 rounded-lg bg-gray-200 dark:bg-gray-800 mb-5" />
      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-4">
          <div className="aspect-video rounded-2xl bg-gray-200 dark:bg-gray-800" />
          <div className="h-7 w-2/3 rounded-xl bg-gray-200 dark:bg-gray-800" />
          <div className="h-4 w-full rounded-lg bg-gray-200/70 dark:bg-gray-800/70" />
          <div className="h-4 w-5/6 rounded-lg bg-gray-200/70 dark:bg-gray-800/70" />
        </div>
        <div className="space-y-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-12 rounded-xl bg-gray-200/80 dark:bg-gray-800/80" />
          ))}
        </div>
      </div>
    </div>
  );
}