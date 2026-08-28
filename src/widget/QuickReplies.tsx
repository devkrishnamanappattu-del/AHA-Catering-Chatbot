interface QuickRepliesProps {
  replies: { id: string; label: string; prompt: string }[];
  onPick: (reply: { id: string; label: string; prompt: string }) => void;
  disabled?: boolean;
  /** Labels the group for screen readers, e.g. "Suggested questions". */
  label?: string;
}

/**
 * Mobile users tap far more than they type, so the chips are the primary
 * interaction, not a decoration. Big targets, wrapping, no horizontal scroll.
 */
export function QuickReplies({ replies, onPick, disabled, label }: QuickRepliesProps) {
  if (replies.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label={label ?? 'Suggested questions'}>
      {replies.map((reply) => (
        <button
          key={reply.id}
          type="button"
          disabled={disabled}
          onClick={() => onPick(reply)}
          className="min-h-[44px] rounded-full border border-line bg-white px-4 py-2 text-sm
                     font-medium text-brick transition-colors hover:border-brick hover:bg-brick-soft
                     disabled:cursor-not-allowed disabled:opacity-50"
        >
          {reply.label}
        </button>
      ))}
    </div>
  );
}
