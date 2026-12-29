"use client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Tooltip } from "radix-ui";
import { useState } from "react";
import { Toaster } from "sonner";
import { ApiError } from "@/lib/api";
import { Tick } from "./motion";

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { staleTime: 10_000, gcTime: 20 * 60_000, refetchOnWindowFocus: true, retry: (n, e) => n < 2 && !(e instanceof ApiError && e.status >= 400 && e.status < 500) } },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <Tooltip.Provider delayDuration={350}>{children}</Tooltip.Provider>
      <Toaster icons={{ success: <Tick className="size-[18px] text-good" /> }} position="bottom-right" offset={{ bottom: 84, right: 24 }} mobileOffset={{ bottom: 146, left: 12, right: 12 }} toastOptions={{ classNames: { toast: "!bg-surface !text-ink !border-line !shadow-pop !font-sans !rounded-lg", description: "!text-ink-2" } }} />
    </QueryClientProvider>
  );
}
