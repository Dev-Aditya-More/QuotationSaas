import { cn } from "@/lib/utils";
import { APP_NAME } from "@/lib/app";

/** Product wordmark (not a customer's logo). */
export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 font-semibold text-lg text-[var(--text-primary)]", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icon.svg" alt="" className="size-8" />
      {APP_NAME}
    </span>
  );
}
