import type { FlexSizingStyle } from './passes/flex-sizing.mts';
import { preserveFlexItemSizes } from './passes/flex-sizing.mts';
import type { FontFamilyNode } from './passes/font-families.mts';
import { normalizeFontFamilies } from './passes/font-families.mts';
import type { TextLineBoxNode, TextLineBoxStyle } from './passes/text-line-boxes.mts';
import { reconcileTextLineBoxes } from './passes/text-line-boxes.mts';

interface OutputPassNode extends Omit<TextLineBoxNode, 'style' | 'children'> {
  style: TextLineBoxStyle & FlexSizingStyle & NonNullable<FontFamilyNode['style']>;
  children?: OutputPassNode[];
}

// Call only after source-backed page band insertion. Each pass owns its
// traversal; keep line-box reconciliation ahead of flex size protection.
export const finishOutputTree = (root: OutputPassNode): void => {
  normalizeFontFamilies(root);
  reconcileTextLineBoxes([root]);
  preserveFlexItemSizes([root]);
};
