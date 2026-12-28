import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6">
      <h1 className="text-xl">This page does not exist</h1>
      <p className="mt-1 text-ink-2">The link may be old, or the item may have been deleted.</p>
      <Link href="/home" className="mt-4 font-medium text-brand-ink underline">Go to Home</Link>
    </main>
  );
}
