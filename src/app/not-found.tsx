import Link from "next/link";

export default function NotFound() {
  return (
    <main className="flex-1 px-4 py-16 max-w-xl w-full mx-auto">
      <h1 className="display text-4xl leading-[1.05] mb-4">No page here</h1>
      <p className="text-sm text-ink-subtle mb-6">The address may be mistyped, or the page may have moved.</p>
      <p className="flex gap-4 text-sm">
        <Link href="/" className="underline">
          Dashboard
        </Link>
        <Link href="/pages" className="underline">
          Find a tool
        </Link>
      </p>
    </main>
  );
}
