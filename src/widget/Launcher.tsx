import { forwardRef } from 'react';

interface LauncherProps {
  open: boolean;
  label: string;
  panelId: string;
  onClick: () => void;
}

export const Launcher = forwardRef<HTMLButtonElement, LauncherProps>(function Launcher(
  { open, label, panelId, onClick },
  ref,
) {
  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      aria-expanded={open}
      aria-controls={panelId}
      aria-label={open ? 'Close the catering assistant' : `Open the catering assistant. ${label}`}
      className="pointer-events-auto flex h-14 min-h-[56px] items-center gap-2.5 rounded-full
                 bg-brick pl-5 pr-6 text-white shadow-launcher transition-transform
                 hover:bg-brick-dark active:scale-[0.97] sm:h-14"
    >
      {open ? <CloseIcon /> : <ChatIcon />}
      <span className="text-base font-semibold">{open ? 'Close' : label}</span>
    </button>
  );
});

function ChatIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9 9 0 0 1-3.9-.9L3 20.5l1.6-4.8A8.3 8.3 0 0 1 3.6 11 8.4 8.4 0 0 1 12 3a8.4 8.4 0 0 1 9 8.5Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M18 6 6 18M6 6l12 12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
