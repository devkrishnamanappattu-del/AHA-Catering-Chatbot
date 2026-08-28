import { forwardRef, type ReactNode } from 'react';

interface ChatPanelProps {
  id: string;
  title: string;
  subtitle: string;
  onClose: () => void;
  children: ReactNode;
}

/**
 * Fills most of the viewport on mobile (where the majority of traffic lands)
 * and sits as a card on desktop. `dvh` rather than `vh` so the mobile browser
 * chrome doesn't cut off the composer.
 */
export const ChatPanel = forwardRef<HTMLDivElement, ChatPanelProps>(function ChatPanel(
  { id, title, subtitle, onClose, children },
  ref,
) {
  return (
    <div
      ref={ref}
      id={id}
      role="dialog"
      // Not modal: the page behind stays usable, so we don't trap focus — we
      // manage it (Escape closes and returns focus to the launcher) instead.
      aria-modal="false"
      aria-label={`${title} chat`}
      className="pointer-events-auto flex animate-rise flex-col overflow-hidden
                 rounded-2xl border border-line bg-cream shadow-panel
                 h-[min(88dvh,720px)] w-[min(100vw-24px,400px)]
                 sm:h-[620px] sm:w-[380px]"
    >
      <header className="flex items-start gap-3 bg-brick px-4 py-3 text-white">
        <div className="flex-1">
          <h2 className="text-base font-semibold leading-tight">{title}</h2>
          <p className="mt-0.5 text-xs text-white/80">{subtitle}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close the catering assistant"
          className="-mr-1 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full
                     text-white/90 hover:bg-white/15 hover:text-white"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M18 6 6 18M6 6l12 12"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
        </button>
      </header>

      {children}
    </div>
  );
});
