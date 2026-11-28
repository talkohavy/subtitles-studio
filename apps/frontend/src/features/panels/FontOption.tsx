import { cn } from '@src/common/utils/cn';
import { formatFontStack, pickClosestWeight, type FontDefinition } from '@src/lib/fonts/fontCatalog';

type FontOptionProps = {
  font: FontDefinition;
  isSelected: boolean;
  disabled: boolean;
  onSelect: () => void;
  className?: string;
};

/**
 * A typeface choice, with its name drawn in the font itself.
 */
export function FontOption(props: FontOptionProps) {
  const { font, isSelected, disabled, onSelect, className } = props;

  return (
    <button
      type='button'
      aria-pressed={isSelected}
      title={font.label}
      disabled={disabled}
      onClick={onSelect}
      className={cn(
        'w-full truncate rounded-lg border px-3 py-2.5 text-left text-[15px] transition-colors outline-none',
        'focus-visible:ring-2 focus-visible:ring-violet-500/60 disabled:cursor-not-allowed disabled:opacity-50',
        isSelected
          ? 'border-violet-500/70 bg-violet-500/10 text-zinc-50'
          : 'border-zinc-800 bg-zinc-900/50 text-zinc-300 hover:border-zinc-700',
        className,
      )}
      style={{
        fontFamily: formatFontStack(font.family),
        fontWeight: pickClosestWeight({ weights: font.weights, weight: 600 }),
      }}
    >
      {font.label}
    </button>
  );
}
