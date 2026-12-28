"use client";
import { CopyIcon } from "@phosphor-icons/react";
import { copyText } from "@/lib/hooks";
import { IconButton } from "./ui";

/** A command, ready to be copied. The program itself never runs it. */
export function Command({ children, label = "command" }: { children: string; label?: string }) {
  return (
    <div className="mt-2 flex items-start rounded-md border border-line/70 bg-soft">
      <pre tabIndex={0} aria-label={label} className="min-w-0 flex-1 overflow-x-auto py-2.5 pl-3.5 pr-2 text-sm leading-relaxed"><code>{children}</code></pre>
      <IconButton label={`Copy the ${label}`} onClick={() => copyText(children, "Copied")} className="m-1 size-8 shrink-0"><CopyIcon className="!size-[18px]" /></IconButton>
    </div>
  );
}
