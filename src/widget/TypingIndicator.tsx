export function TypingIndicator() {
  return (
    <div className="flex items-center gap-3" aria-hidden="true">
      <div className="flex items-center gap-1 rounded-2xl rounded-bl-sm bg-shell px-4 py-3">
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className="block h-2 w-2 animate-blink rounded-full bg-muted"
            style={{ animationDelay: `${i * 160}ms` }}
          />
        ))}
      </div>
    </div>
  );
}
