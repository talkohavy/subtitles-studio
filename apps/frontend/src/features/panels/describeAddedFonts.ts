import { formatCount } from '@src/common/utils/formatCount';
import type { AddCustomFontFilesResult } from '@src/lib/fonts/customFonts';

type AddedFontsMessage = {
  isError: boolean;
  title: string;
  description?: string;
};

const listFormatter = new Intl.ListFormat('en', { type: 'conjunction' });

const NOT_SAVED_MESSAGE = 'This browser won’t keep them, so add them again after reloading the page.';

/**
 * What to tell the user after they add font files: which families were added, and why any files weren't.
 */
export function describeAddedFonts(result: AddCustomFontFilesResult): AddedFontsMessage {
  const { families, skipped, isSaved } = result;

  const [firstSkipped] = skipped;
  const otherSkippedCount = skipped.length - 1;
  const skippedSummary = firstSkipped
    ? [
        `“${firstSkipped.fileName}” ${firstSkipped.reason}.`,
        otherSkippedCount > 0 ? `${formatCount({ count: otherSkippedCount, noun: 'other file' })} skipped.` : '',
      ]
        .filter(Boolean)
        .join(' ')
    : '';

  if (families.length === 0) {
    return { isError: true, title: skippedSummary || 'No fonts were added.' };
  }

  const description = [skippedSummary, isSaved ? '' : NOT_SAVED_MESSAGE].filter(Boolean).join(' ');
  const familyList = listFormatter.format(families);

  return { isError: false, title: `Added ${familyList}.`, description: description || undefined };
}
