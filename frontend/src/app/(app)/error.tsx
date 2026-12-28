"use client";
import { Button, Page } from "@/components/ui";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <Page title="This page ran into a problem">
      <p className="max-w-[60ch] text-ink-2">Your data is safe: the problem is only in showing it. Try again, and reload the page if it stays.</p>
      <div className="mt-4 flex gap-2"><Button look="primary" onClick={reset}>Try again</Button><Button onClick={() => location.reload()}>Reload</Button></div>
    </Page>
  );
}
