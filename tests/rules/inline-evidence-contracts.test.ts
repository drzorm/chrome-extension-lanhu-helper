import { describe, expect, expectTypeOf, it } from 'vitest';
import { applySourceNoWrap } from '../../src/core/conversion/rules/typography/source-nowrap.mts';
import type { isSourceSplitText } from '../../src/core/conversion/rules/typography/split-text.mts';
import { compileInlineBox, type InlineEvidence, type InlineTextEvidence } from '../../src/core/source/box-evidence.mts';
import { compilePsPointText } from '../../src/core/source/ps/text-and-stroke.mts';
import { isRectangle } from '../../src/core/source/rectangle.mts';

type BoxLayer = Parameters<typeof compileInlineBox>[0];
type SplitOptions = NonNullable<Parameters<typeof isSourceSplitText>[2]>;
type NowrapOptions = Parameters<typeof applySourceNoWrap>[3];

const parent = { id: 'owner', type: 'layer-group' };
const textLayer = () => ({
  id: 'text',
  parentID: 'owner',
  type: 'text',
  layerOriginFrame: { x: 0, y: 0, width: 22, height: 28 },
  ddsOriginFrame: { x: 0, y: 0, width: 22, height: 28 },
  textBehaviour: 0,
  font: {
    content: '1/6',
    size: 14,
    line: 28,
    styles: [{ content: '1/6', size: '14', minimumLineHeight: 28, maximumLineHeight: 28 }],
  },
});
const paintLayer = () => ({
  id: 'paint',
  parentID: 'owner',
  type: 'shape',
  layerOriginFrame: { x: 0, y: 0, width: 22, height: 28 },
  ddsOriginFrame: { x: 0, y: 0, width: 22, height: 28 },
  ddsType: 'rectangle',
});

const inlineRecord = (id: string, layer: BoxLayer) =>
  compileInlineBox({ ...layer, id }, [parent, { ...layer, id }] as BoxLayer[], new Map([['owner', 1]]), isRectangle);

describe('inline and point-text evidence views', () => {
  it('accepts the inline producer record in both text consumers', () => {
    const text = inlineRecord('text', textLayer());
    const paint = inlineRecord('paint', paintLayer());
    expect(text?.kind).toBe('text');
    expect(paint?.kind).toBe('paint');
    expectTypeOf(text).toEqualTypeOf<InlineEvidence | null>();
    // Narrowing keeps the fixed-line fields on the text variant only.
    expectTypeOf<Extract<InlineEvidence, { kind: 'text' }>>().toEqualTypeOf<InlineTextEvidence>();

    const index: NonNullable<SplitOptions['layerDataIndex']> = { 'inline:text': text, 'inline:paint': paint };
    expect(index['inline:text']).toBe(text);
    expectTypeOf<NonNullable<SplitOptions['layerDataIndex']>[`inline:${string}`]>().toEqualTypeOf<
      InlineEvidence | null | undefined
    >();
  });

  it('keeps the fixed-line read lenient instead of adding a kind gate', () => {
    const node = {
      type: 'lanhutext',
      layerId: 'counter',
      rowDims: { left: 107, top: 9, width: 22, height: 28 },
      style: { fontSize: 14, lineHeight: 28 },
      data: { value: '1/6' },
      props: {
        lines: 1,
        text: '1/6',
        style: { width: 22, height: 28, fontSize: 14, lineHeight: 28, overflowWrap: 'break-word' },
      },
    };
    const frame = { x: 107, y: 9, width: 22, height: 28 };
    const fixedLine = { height: 28, fontSize: 14 };
    const apply = (entry: unknown) => {
      const style: Record<string, unknown> = { ...node.props.style };
      applySourceNoWrap(node, style, null, {
        // A deliberately foreign entry: the consumer reads it without a validator.
        layerDataIndex: { 'inline:counter': entry } as unknown as NonNullable<NowrapOptions['layerDataIndex']>,
        parentStyle: { display: 'flex', flexDirection: 'row' },
      });
      return style.whiteSpace;
    };
    // `kind` is absent on purpose: the read accepts any entry with fixedLine.
    expect(apply({ text: '1/6', frame, fixedLine })).toBe('nowrap');
    expect(apply({ kind: 'text', text: '1/6', frame, fixedLine })).toBe('nowrap');
    expect(apply({ kind: 'paint', text: '1/6', frame })).toBeUndefined();
  });

  it('accepts the point-text producer record as a nowrap index entry', () => {
    const identity = { xx: 1, xy: 0, yx: 0, yy: 1, tx: 0, ty: 0 };
    const pointText = compilePsPointText({
      type: 'textLayer',
      left: 30,
      top: 40,
      width: 117,
      height: 36,
      _orgBounds: { left: 30, top: 40, right: 147, bottom: 76 },
      textInfo: {
        text: 'First\rSecond',
        size: 16,
        fontPostScriptName: 'Example-Regular',
        _orgTransform: identity,
        textShape: [{ char: 'paint', orientation: 'horizontal', transform: identity }],
        textStyleRange: [{ textStyle: { fontPostScriptName: 'Example-Regular', impliedFontSize: 16 } }],
      },
    });
    expect(pointText?.text).toBe('First\nSecond');
    const index: NonNullable<NowrapOptions['layerDataIndex']> = { 'pointText:17': pointText };
    expect(index['pointText:17']).toBe(pointText);
  });
});
