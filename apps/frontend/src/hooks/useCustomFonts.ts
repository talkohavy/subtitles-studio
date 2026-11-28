import { useSyncExternalStore } from 'react';
import { customFontRegistry, type CustomFontDefinition } from '@src/lib/fonts/customFontRegistry';

function subscribe(listener: () => void) {
  return customFontRegistry.subscribe(listener);
}

function getSnapshot(): ReadonlyArray<CustomFontDefinition> {
  return customFontRegistry.getSnapshot();
}

export function useCustomFonts(): ReadonlyArray<CustomFontDefinition> {
  const customFonts = useSyncExternalStore(subscribe, getSnapshot);

  return customFonts;
}
