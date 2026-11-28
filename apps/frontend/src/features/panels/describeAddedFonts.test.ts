import { describe, expect, it } from 'vite-plus/test';
import { describeAddedFonts } from './describeAddedFonts';

describe('describeAddedFonts', () => {
  it('should list the added families', () => {
    const actualResult = describeAddedFonts({ families: ['Assistant', 'Gan CLM'], skipped: [], isSaved: true });

    const expectedResult = { isError: false, title: 'Added Assistant and Gan CLM.', description: undefined };
    expect(actualResult).toEqual(expectedResult);
  });

  it('should explain the first skipped file and count the rest', () => {
    const skipped = [
      { fileName: 'Rubik-Italic.ttf', reason: 'is italic, and captions use upright styles' },
      { fileName: 'Rubik-BoldItalic.ttf', reason: 'is italic, and captions use upright styles' },
    ];

    const actualResult = describeAddedFonts({ families: ['Rubik'], skipped, isSaved: true });

    const expectedResult = {
      isError: false,
      title: 'Added Rubik.',
      description: '“Rubik-Italic.ttf” is italic, and captions use upright styles. 1 other file skipped.',
    };
    expect(actualResult).toEqual(expectedResult);
  });

  it('should be an error when nothing was added', () => {
    const skipped = [{ fileName: 'carmela.eot', reason: 'isn’t a TTF, OTF, WOFF or WOFF2 font' }];

    const actualResult = describeAddedFonts({ families: [], skipped, isSaved: true });

    const expectedResult = { isError: true, title: '“carmela.eot” isn’t a TTF, OTF, WOFF or WOFF2 font.' };
    expect(actualResult).toEqual(expectedResult);
  });

  it('should warn when the browser would not keep the fonts', () => {
    const actualResult = describeAddedFonts({ families: ['Assistant'], skipped: [], isSaved: false });

    expect(actualResult.description).toMatch(/after reloading/);
  });
});
