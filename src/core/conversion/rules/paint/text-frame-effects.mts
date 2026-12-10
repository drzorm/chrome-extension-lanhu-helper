import {
  type EffectFactIndex,
  matchFrameEffect as frame_effect_record,
  matchTextEffect as text_effect_record,
} from '../../../source/ps/effect-match.mts';
import { compileGradientText } from '../typography/gradient-text.mts';
import { compileInsetGradientFrame, compileOutsetTextFrame, isOpaqueTextFill } from './frame-effects.mts';

type EffectSource = NonNullable<Parameters<typeof text_effect_record>[0]>;
interface RawNode extends EffectSource {
  loopType?: unknown;
  condition?: unknown;
  styleObj?: unknown;
  props?: EffectSource['props'] & { styleObj?: unknown };
}
interface EffectNode {
  type?: unknown;
  style?: Record<string, unknown>;
}

// PS text layers keep the gradient fill and effect stack only in the raw layer
// document; the generated schema drops the outer glow and reads the gradient
// direction with a CSS angle that is flipped for vertical gradients.
export const resolveTextEffects = (
  raw: RawNode | null | undefined,
  node: EffectNode,
  index: EffectFactIndex | null | undefined
) => {
  const style = node?.style;
  if (
    !style ||
    !raw ||
    node.type !== 'text' ||
    style.WebkitBackgroundClip !== 'text' ||
    raw.condition ||
    raw.loopType ||
    Object.keys(raw.styleObj || {}).length ||
    Object.keys(raw.props?.styleObj || {}).length
  )
    return null;
  // Identity/text/geometry gates remain in the source query; compilation sees
  // only the uniquely matched fact and never reads the mixed runtime index.
  // The compiler accepts the actual source fact model, including nullable
  // colors/stops. Do not revalidate, clone or normalize the matched wire here.
  const result = compileGradientText(style, text_effect_record(raw, index));
  return result.kind === 'applied' ? result.patch : null;
};

// CSS text strokes are centered on the glyph outline, while a PS frame stroke sits
// outside it. LaHu writes the frame width as the stroke width, so half of the halo
// covers the fill: a 3px white frame over 13px bold text swallows the glyph. Widen
// the stroke to twice the source width and paint the fill above it, which keeps the
// halo outside only. A transparent or gradient-clipped fill would show the inner
// half, so those nodes keep the generated stroke.
export const resolveOutsetTextFrame = (
  raw: RawNode | null | undefined,
  node: EffectNode,
  index: EffectFactIndex | null | undefined
) => {
  const style = node?.style;
  const stroke = /^(\d+(?:\.\d+)?)px\s+rgba\(([^)]*)\)$/.exec(String(style?.WebkitTextStroke ?? '').trim());
  if (
    !style ||
    !stroke ||
    node.type !== 'text' ||
    !raw ||
    raw.condition ||
    raw.loopType ||
    Object.keys(raw.styleObj || {}).length ||
    Object.keys(raw.props?.styleObj || {}).length ||
    style.WebkitBackgroundClip === 'text' ||
    !isOpaqueTextFill(style)
  )
    return null;
  return compileOutsetTextFrame({ width: stroke[1], color: stroke[2] }, text_effect_record(raw, index)?.frame);
};

// LaHu writes an inset gradient frame as a solid border in the frame's default
// color, which drops the ring to black. A 2px ring cannot show the gradient itself,
// so repaint only that unproven default with the average stop color.
export const resolveFrameBorder = (
  raw: RawNode | null | undefined,
  node: EffectNode,
  index: EffectFactIndex | null | undefined
) => {
  const style = node?.style;
  const border = /^(\d+(?:\.\d+)?)px\s+solid\s+rgba\(([^)]*)\)$/.exec(String(style?.border ?? '').trim());
  if (
    !style ||
    !border ||
    node.type !== 'block' ||
    !raw ||
    raw.condition ||
    raw.loopType ||
    style.borderImage ||
    /(?:Top|Right|Bottom|Left)(?:Width|Color|Style)/.test(Object.keys(style).join(','))
  )
    return null;
  return compileInsetGradientFrame({ width: border[1], color: border[2] }, frame_effect_record(raw, index));
};
