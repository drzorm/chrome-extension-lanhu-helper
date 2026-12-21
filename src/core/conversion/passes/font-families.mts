export interface FontFamilyNode {
  style?: { fontFamily?: unknown; fontWeight?: unknown };
  children?: FontFamilyNode[];
}
interface FamilyAlias {
  fontFamily: string;
  fontWeight?: number;
}
const aliases = new Map<string, FamilyAlias>([
  ['MicrosoftYaHei', { fontFamily: 'Microsoft YaHei' }],
  ['MicrosoftYaHei-Bold', { fontFamily: 'Microsoft YaHei' }],
  ['MicrosoftYaHeiRegular', { fontFamily: 'Microsoft YaHei' }],
  ['MicrosoftYaHeiSemibold', { fontFamily: 'Microsoft YaHei', fontWeight: 600 }],
  ['AlibabaPuHuiTi-Bold', { fontFamily: 'Alibaba PuHuiTi' }],
  ['AlibabaPuHuiTi_2_95_ExtraBold', { fontFamily: '"Alibaba PuHuiTi 3.0"', fontWeight: 800 }],
  ['DIN-Bold', { fontFamily: 'DIN' }],
  ['DINPro-Medium', { fontFamily: 'DINPro' }],
  ['FZFW-QingYinTiS-E--GB1-0', { fontFamily: 'FZFW Qing Yin TiS E' }],
  ['AdobeHeitiStd-Regular', { fontFamily: 'Adobe Heiti Std' }],
]);
const placeholders = new Set(['FontName']);

const hasStringFamily = (
  style: NonNullable<FontFamilyNode['style']>
): style is { fontFamily: string; fontWeight?: unknown } => typeof style.fontFamily === 'string';

// Output-only, pre-order normalization. This neither inspects installed fonts
// nor changes source text/size/layout or supplies a replacement font file.
export const normalizeFontFamilies = (node: FontFamilyNode): void => {
  const style = node.style;
  if (style && hasStringFamily(style)) {
    if (style.fontFamily === 'PingFangSC-Regular') style.fontFamily = 'PingFangSC-Medium';
    const alias = aliases.get(style.fontFamily);
    if (alias) {
      style.fontFamily = alias.fontFamily;
      if (alias.fontWeight !== undefined && (style.fontWeight === undefined || style.fontWeight === 'normal')) {
        style.fontWeight = alias.fontWeight;
      }
    }
  }
  for (const child of node.children || []) normalizeFontFamilies(child);
};
export interface FontRewriteStats {
  total: number;
  placeholders: Record<string, number>;
}
export const getFontRewriteStats = (tree: FontFamilyNode | FontFamilyNode[] | null | undefined): FontRewriteStats => {
  const stats: FontRewriteStats = { total: 0, placeholders: {} };
  const walk = (node: FontFamilyNode): void => {
    const fontFamily = node.style?.fontFamily;
    if (typeof fontFamily === 'string' && fontFamily) {
      stats.total += 1;
      if (placeholders.has(fontFamily)) stats.placeholders[fontFamily] = (stats.placeholders[fontFamily] || 0) + 1;
    }
    for (const child of node.children || []) walk(child);
  };
  for (const node of Array.isArray(tree) ? tree : [tree]) if (node) walk(node);
  return stats;
};
