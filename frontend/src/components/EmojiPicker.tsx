const EMOJIS = [
  '😀', '😂', '🥹', '😍', '🤩', '😎', '🥳', '😇',
  '🙏', '👍', '👎', '👏', '🙌', '🤝', '❤️', '🔥',
  '✨', '🎉', '💯', '✅', '🔒', '🛡️', '👀', '🤔',
  '😢', '😮', '😱', '🤯', '😴', '🤗', '🫶', '👋',
];

interface EmojiPickerProps {
  onSelect: (emoji: string) => void;
}

export function EmojiPicker({ onSelect }: EmojiPickerProps) {
  return (
    <div className="grid w-64 grid-cols-8 gap-1 rounded-xl border border-slate-200 bg-white p-2.5 shadow-xl dark:border-slate-700 dark:bg-[#233138]">
      {EMOJIS.map((emoji) => (
        <button
          key={emoji}
          type="button"
          onClick={() => onSelect(emoji)}
          className="flex h-7 w-7 items-center justify-center rounded-lg text-lg transition hover:bg-slate-100 dark:hover:bg-[#111b21]"
        >
          {emoji}
        </button>
      ))}
    </div>
  );
}
