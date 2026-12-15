import type { ConvertedNode } from '../../converted-node.mts';

const dateTime = /^(\d{4}-\d{2}-\d{2})(\d{1,2}:\d{2}(?::\d{2})?)$/;
const length = (value: unknown) => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const match = /^(-?\d+(?:\.\d+)?)px$/.exec(value.trim());
    if (match) return Number(match[1]);
  }
  return null;
};

// DDS can concatenate a date and a time text layer with no separator. A box
// tall enough for two lines and an unseparated YYYY-MM-DDhh:mm:ss string is
// direct evidence for a hard line break; a single-line box or an already
// separated string keeps its content.
export const applyDateTimeBreak = (node: ConvertedNode): void => {
  if (node.type !== 'text' || typeof node.text !== 'string') return;
  const match = dateTime.exec(node.text.trim());
  if (!match) return;
  const height = length(node.style.height);
  const lineHeight = length(node.style.lineHeight);
  if (height === null || lineHeight === null || lineHeight <= 0 || height < lineHeight * 2 - 0.5) return;
  node.text = `${match[1]}<br/>${match[2]}`;
};
