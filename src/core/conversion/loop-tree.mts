import { isNonArrayObject } from './assemble-style.mts';
import { readLoopArray } from './bindings.mts';
import type { GutterStyle, LoopPosition, LoopTemplate } from './rules/layout/loop-gutters.mts';
import { normalizeLoopGutter } from './rules/layout/loop-gutters.mts';

interface LoopContext {
  index: number;
  item: unknown;
  scoped?: true;
}
interface ChildSource<Raw> extends LoopTemplate {
  children?: (Raw | null | undefined)[];
  loop?: unknown;
  loopData?: unknown;
}
interface ChildOptions {
  parentStyle: GutterStyle;
  treePath?: string;
  loopPosition?: LoopPosition | null;
}
interface LoopAnnotation {
  loopExpandedFrom?: unknown;
  loopItemCount?: number;
  loopTemplate?: true;
}

// Scope and expand source loops without using source IDs as instance identities.
export const getScopedLoopContext = (
  node: { loop?: unknown } | null | undefined,
  loopContext: LoopContext | null
): LoopContext | null => {
  if (!loopContext) {
    return null;
  }

  const scopedLoop = Array.isArray(node?.loop) ? node.loop : [];
  const scopedItem = scopedLoop[loopContext.index];

  if (isNonArrayObject(scopedItem)) {
    return {
      index: loopContext.index,
      item: scopedItem,
      scoped: true,
    };
  }

  return loopContext;
};

export const buildChildren = <
  Raw extends LoopTemplate,
  Output extends { style: GutterStyle },
  Options extends ChildOptions,
>(
  node: ChildSource<Raw>,
  loopContext: LoopContext | null,
  parseNode: (raw: Raw | null | undefined, context: LoopContext | null, options: Options) => Output | null,
  options: Options
): Output[] => {
  const rawChildren = Array.isArray(node.children) ? node.children : [];
  const loopArr = node.loopType === true ? readLoopArray(node) : [];

  if (loopArr.length > 0) {
    const children: Output[] = [];

    for (let index = 0; index < loopArr.length; index += 1) {
      const nextLoopContext = {
        index,
        item: loopArr[index],
      };

      for (const [childIndex, child] of rawChildren.entries()) {
        const parsedChild = parseNode(child, nextLoopContext, {
          ...options,
          treePath: `${options.treePath}/l${index}/c${childIndex}`,
          loopPosition: rawChildren.length === 1 && !child?.condition ? { index, count: loopArr.length } : null,
        });
        if (parsedChild) {
          children.push(parsedChild);
        }
      }
    }

    normalizeLoopGutter(node, children, options.parentStyle);
    return children;
  }

  return rawChildren
    .map((child, index) =>
      parseNode(child, loopContext, {
        ...options,
        treePath: `${options.treePath}/c${index}`,
      })
    )
    .filter((node): node is Output => Boolean(node));
};

export const annotateLoop = (
  node: { loopType?: unknown; loop?: unknown; loopData?: unknown; layerId?: unknown; id?: unknown },
  nextNode: LoopAnnotation
): void => {
  if (node.loopType === true) {
    const count = readLoopArray(node).length;
    if (count > 0) {
      nextNode.loopExpandedFrom = node.layerId || node.id || '(anonymous)';
      nextNode.loopItemCount = count;
    } else {
      nextNode.loopTemplate = true;
    }
  }
};
