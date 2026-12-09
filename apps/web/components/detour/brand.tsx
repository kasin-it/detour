import { cn } from "@/lib/utils";

/**
 * Detour's mark: a traffic-yellow detour plate with the arrow that leaves the straight road
 * and rejoins it further on. Colours are fixed (it is a sign), so it reads on any background.
 */
export function DetourMark({ className, title }: { className?: string; title?: string }) {
  return (
    <svg
      aria-hidden={title ? undefined : true}
      className={cn("size-6 shrink-0", className)}
      role={title ? "img" : undefined}
      viewBox="0 0 32 32"
      xmlns="http://www.w3.org/2000/svg"
    >
      {title ? <title>{title}</title> : null}
      <rect fill="#ffc800" height="30" rx="6" width="30" x="1" y="1" />
      <rect fill="none" height="25" rx="3.5" stroke="#1b2026" strokeWidth="1.5" width="25" x="3.5" y="3.5" />
      <path
        d="M11 25v-5.5a3 3 0 0 1 3-3h4a3 3 0 0 0 3-3V9.5"
        fill="none"
        stroke="#1b2026"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="3"
      />
      <path d="M16.6 11.4 21 6.6l4.4 4.8z" fill="#1b2026" stroke="#1b2026" strokeLinejoin="round" strokeWidth="1" />
    </svg>
  );
}

/** The mark plus the name, set in the condensed display face. */
export function DetourWordmark({ className, markClassName }: { className?: string; markClassName?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 font-display font-extrabold text-2xl leading-none tracking-tight", className)}>
      <DetourMark className={markClassName} />
      <span>detour</span>
    </span>
  );
}
