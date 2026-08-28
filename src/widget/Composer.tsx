import { useRef, useState, type FormEvent, type KeyboardEvent } from 'react';

interface ComposerProps {
  onSend: (text: string) => void;
  disabled?: boolean;
  placeholder?: string;
}

const MAX_LENGTH = 2000;

export function Composer({ onSend, disabled, placeholder }: ComposerProps) {
  const [value, setValue] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const submit = (event?: FormEvent): void => {
    event?.preventDefault();
    const text = value.trim();
    if (text === '' || disabled) return;
    onSend(text);
    setValue('');
    if (textareaRef.current) textareaRef.current.style.height = 'auto';
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    // Enter sends; Shift+Enter is a newline. Standard chat behaviour.
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      submit();
    }
  };

  const autoGrow = (el: HTMLTextAreaElement): void => {
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  };

  return (
    <form
      onSubmit={submit}
      className="flex items-end gap-2 border-t border-line bg-white px-3 py-3"
    >
      <label htmlFor="aha-composer" className="aha-sr-only">
        Type a message to the catering assistant
      </label>
      <textarea
        id="aha-composer"
        ref={textareaRef}
        rows={1}
        value={value}
        maxLength={MAX_LENGTH}
        disabled={disabled}
        placeholder={placeholder ?? 'Ask a question…'}
        onChange={(e) => {
          setValue(e.target.value);
          autoGrow(e.target);
        }}
        onKeyDown={onKeyDown}
        // 16px prevents iOS Safari zooming the page on focus.
        className="aha-scroll max-h-[120px] min-h-[44px] flex-1 resize-none rounded-2xl border
                   border-line bg-cream px-4 py-3 text-base text-ink placeholder:text-muted
                   focus:border-brick focus:outline-none disabled:opacity-60"
      />
      <button
        type="submit"
        disabled={disabled || value.trim() === ''}
        aria-label="Send message"
        className="flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full
                   bg-brick text-white transition-colors hover:bg-brick-dark
                   disabled:cursor-not-allowed disabled:bg-line disabled:text-muted"
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M4 12 20 4l-3.4 8L20 20 4 12Z"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinejoin="round"
          />
        </svg>
      </button>
    </form>
  );
}
