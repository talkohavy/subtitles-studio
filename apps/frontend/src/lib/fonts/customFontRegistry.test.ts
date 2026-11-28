import { afterEach, describe, expect, it } from 'vite-plus/test';
import { buildCustomFontDefinitions, customFontRegistry, type CustomFontFace } from './customFontRegistry';
import { FontIds, getCanvasFont, getFontDefinition } from './fontCatalog';

function makeFace(props: { family: string; minWeight: number; maxWeight?: number }): CustomFontFace {
  const { family, minWeight, maxWeight = minWeight } = props;

  return { id: `${family}-${minWeight}`, family, minWeight, maxWeight, fileName: `${family}.ttf` };
}

describe('buildCustomFontDefinitions', () => {
  it('should group the faces of a family into one font with all their weights', () => {
    const faces = [
      makeFace({ family: 'Assistant', minWeight: 700 }),
      makeFace({ family: 'Assistant', minWeight: 400 }),
    ];

    const actualResult = buildCustomFontDefinitions(faces);

    const expectedResult = [
      { id: 'custom:Assistant', label: 'Assistant', family: 'Custom Assistant', weights: [400, 700] },
    ];
    expect(actualResult).toEqual(expectedResult);
  });

  it('should list every whole-hundred weight a variable font covers', () => {
    const faces = [makeFace({ family: 'Rubik', minWeight: 300, maxWeight: 900 })];

    const actualResult = buildCustomFontDefinitions(faces)[0]?.weights;

    expect(actualResult).toEqual([300, 400, 500, 600, 700, 800, 900]);
  });

  it('should sort the fonts by name', () => {
    const faces = [makeFace({ family: 'Yehuda CLM', minWeight: 700 }), makeFace({ family: 'Gan CLM', minWeight: 700 })];

    const actualResult = buildCustomFontDefinitions(faces).map((font) => font.label);

    expect(actualResult).toEqual(['Gan CLM', 'Yehuda CLM']);
  });

  it('should keep quotes out of the CSS family name', () => {
    const faces = [makeFace({ family: 'My "Quoted" Font', minWeight: 400 })];

    const actualResult = buildCustomFontDefinitions(faces)[0]?.family;

    expect(actualResult).toBe('Custom My Quoted Font');
  });
});

describe('getFontDefinition with custom fonts', () => {
  afterEach(() => {
    customFontRegistry.setFaces([]);
  });

  it('should find a custom font once it is added', () => {
    customFontRegistry.setFaces([makeFace({ family: 'Gan CLM', minWeight: 700 })]);

    const actualResult = getFontDefinition('custom:Gan CLM').label;

    expect(actualResult).toBe('Gan CLM');
  });

  it('should fall back to the first built-in font when the custom font is missing', () => {
    const actualResult = getFontDefinition('custom:Removed Font').id;

    expect(actualResult).toBe(FontIds.Inter);
  });

  it('should draw a custom font at its closest weight', () => {
    customFontRegistry.setFaces([makeFace({ family: 'Gan CLM', minWeight: 700 })]);

    const actualResult = getCanvasFont({ fontId: 'custom:Gan CLM', weight: 400, sizePx: 40 });

    expect(actualResult).toBe('700 40.00px "Custom Gan CLM", "Rubik Variable", system-ui, sans-serif');
  });
});
