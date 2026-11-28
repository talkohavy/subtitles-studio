import { useState } from 'react';
import { Upload, X } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@src/common/utils/cn';
import { getCustomFontId, type CustomFontId } from '@src/lib/fonts/customFontRegistry';
import { ACCEPTED_FONT_TYPES, addCustomFontFiles, removeCustomFont } from '@src/lib/fonts/customFonts';
import { DEFAULT_SUBTITLE_STYLE } from '@src/lib/renderer/presets';
import { IconButton } from '../../components/ui/Button';
import { useCustomFonts } from '../../hooks/useCustomFonts';
import { useFileDrop } from '../../hooks/useFileDrop';
import { useFilePicker } from '../../hooks/useFilePicker';
import { describeAddedFonts } from './describeAddedFonts';
import { FontOption } from './FontOption';
import type { FontId } from '@src/lib/fonts/fontCatalog';

type CustomFontsFieldProps = {
  selectedFontId: FontId;
  isEditable: boolean;
  onSelect: (fontId: FontId) => void;
};

/**
 * The fonts the user added from their computer, and a drop zone to add more. They're kept in this browser only.
 */
export function CustomFontsField(props: CustomFontsFieldProps) {
  const { selectedFontId, isEditable, onSelect } = props;

  const customFonts = useCustomFonts();
  const [isAdding, setIsAdding] = useState(false);

  async function handleFiles(files: Array<File>) {
    setIsAdding(true);

    try {
      const result = await addCustomFontFiles(files);
      const message = describeAddedFonts(result);
      const [firstFamily] = result.families;

      if (message.isError) toast.error(message.title);
      else toast.success(message.title, { description: message.description });

      if (firstFamily && isEditable) onSelect(getCustomFontId(firstFamily));
    } finally {
      setIsAdding(false);
    }
  }

  async function handleRemove(fontId: CustomFontId) {
    if (fontId === selectedFontId) onSelect(DEFAULT_SUBTITLE_STYLE.fontId);

    await removeCustomFont(fontId);
  }

  const { isDragOver, dropHandlers } = useFileDrop({ onFiles: handleFiles });
  const { fileInput, openFilePicker } = useFilePicker({
    accept: ACCEPTED_FONT_TYPES,
    onFiles: handleFiles,
    multiple: true,
  });

  return (
    <div className='space-y-2'>
      {customFonts.length > 0 && (
        <div className='grid grid-cols-2 gap-2'>
          {customFonts.map((font) => (
            <div key={font.id} className='relative'>
              <FontOption
                font={font}
                isSelected={font.id === selectedFontId}
                disabled={!isEditable}
                onSelect={() => onSelect(font.id)}
                className='pr-8'
              />
              <IconButton
                label={`Remove ${font.label}`}
                icon={<X className='size-3.5' />}
                disabled={!isEditable}
                onClick={() => handleRemove(font.id)}
                className='absolute top-1/2 right-1 size-6 -translate-y-1/2 text-zinc-500'
              />
            </div>
          ))}
        </div>
      )}
      <button
        type='button'
        onClick={openFilePicker}
        disabled={isAdding}
        {...dropHandlers}
        className={cn(
          'flex w-full items-center gap-3 rounded-lg border border-dashed px-3 py-2.5 text-left transition-colors',
          'outline-none focus-visible:border-violet-500 disabled:cursor-wait disabled:opacity-60',
          isDragOver
            ? 'border-violet-500 bg-violet-500/10'
            : 'border-zinc-700 hover:border-zinc-500 hover:bg-zinc-800/40',
        )}
      >
        <Upload className='size-4 shrink-0 text-zinc-400' />
        <span className='min-w-0 space-y-0.5'>
          <span className='block text-sm text-zinc-200'>{isAdding ? 'Adding fonts…' : 'Add your own fonts'}</span>
          <span className='block text-xs text-zinc-500'>TTF, OTF, WOFF or WOFF2. Kept in this browser only.</span>
        </span>
      </button>
      {fileInput}
    </div>
  );
}
