interface HelpTipProps {
  text: string;
}

/** Hover or focus a question mark for field help. */
export function HelpTip({ text }: HelpTipProps) {
  return (
    <span className="group relative ml-1 inline-flex align-middle">
      <button
        type="button"
        className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-current/40 text-[10px] leading-none opacity-70 hover:opacity-100 focus:outline-none focus:ring-1 focus:ring-zscaler"
        aria-label="Help"
      >
        ?
      </button>
      <span
        role="tooltip"
        className="pointer-events-none absolute left-0 top-full z-40 mt-2 hidden w-64 max-w-[min(16rem,calc(100vw-1.5rem))] rounded-md border border-panel-border bg-panel px-3 py-2 text-left text-xs font-normal text-ink shadow-lg group-hover:block group-focus-within:block"
      >
        {text}
      </span>
    </span>
  );
}
