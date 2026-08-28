import { useEffect, useRef, type ReactNode } from 'react';

import type { UiMessage } from '../lib/session';
import { TypingIndicator } from './TypingIndicator';

interface MessageListProps {
  messages: UiMessage[];
  thinking: boolean;
  phone: string | null;
  children?: ReactNode;
}

export function MessageList({ messages, thinking, phone, children }: MessageListProps) {
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' });
  }, [messages.length, thinking, children]);

  return (
    <div
      className="aha-scroll flex-1 overflow-y-auto px-4 py-4"
      // `log` + polite: new messages are announced without stealing focus.
      role="log"
      aria-live="polite"
      aria-relevant="additions text"
      aria-label="Conversation"
    >
      <ul className="flex flex-col gap-3">
        {messages.map((message) => (
          <li
            key={message.id}
            className={message.role === 'user' ? 'flex justify-end' : 'flex justify-start'}
          >
            <div className="max-w-[85%]">
              <p className="aha-sr-only">{message.role === 'user' ? 'You said' : 'Assistant said'}</p>
              <div
                className={
                  message.role === 'user'
                    ? 'animate-rise whitespace-pre-wrap rounded-2xl rounded-br-sm bg-brick px-4 py-3 text-base text-white'
                    : 'animate-rise whitespace-pre-wrap rounded-2xl rounded-bl-sm bg-shell px-4 py-3 text-base text-ink'
                }
              >
                {message.text}
              </div>

              {message.escalated && phone ? (
                <a
                  href={`tel:${phone.replace(/[^\d+]/g, '')}`}
                  className="mt-2 inline-flex min-h-[44px] items-center gap-2 rounded-full border
                             border-brick bg-white px-4 py-2 text-sm font-medium text-brick
                             hover:bg-brick-soft"
                >
                  <PhoneIcon />
                  Call {phone}
                </a>
              ) : null}
            </div>
          </li>
        ))}
      </ul>

      {thinking ? (
        <div className="mt-3">
          <TypingIndicator />
          <p className="aha-sr-only" role="status">
            Assistant is typing
          </p>
        </div>
      ) : null}

      {children}

      <div ref={endRef} />
    </div>
  );
}

function PhoneIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.2a2 2 0 0 1 2.1-.5c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
