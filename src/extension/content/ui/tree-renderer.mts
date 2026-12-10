interface TreePresentation {
  id?: string;
  treeKey?: string;
  type?: string;
  text?: unknown;
  src?: unknown;
  description?: string;
  style?: { background?: unknown; backgroundImage?: unknown };
  children: TreePresentation[];
}
type TreeKey = TreePresentation['treeKey'];
interface TreeItem extends HTMLLIElement {
  labelSignature?: string;
}
interface TreePresentationState {
  selectedKey?: TreeKey;
  collapsed: ReadonlySet<TreeKey>;
}

const getBackgroundImageSrc = (value: unknown) => {
  if (typeof value !== 'string') {
    return '';
  }

  const match = /url\(\s*(['"]?)(.*?)\1\s*\)/.exec(value);
  return match ? match[2] : '';
};

const createImage = (doc: Document, src: unknown, alt: string) => {
  const image = doc.createElement('img');
  image.className = 'lanhu-helper-tree-label-image';
  image.loading = 'lazy';
  image.decoding = 'async';
  // Keep the browser's original DOM-string coercion for raw image values.
  image.src = (src || '') as string;
  image.alt = alt;
  return image;
};

const createBackgroundImage = (doc: Document, src: string, alt: string) => {
  const image = createImage(doc, src, alt);
  image.style.flex = '1';
  image.style.maxWidth = '100%';
  image.style.height = '30px';
  return image;
};

const createTypeLabel = (doc: Document, type: string) => {
  const typeLabel = doc.createElement('span');
  typeLabel.style.flexShrink = '0';
  typeLabel.textContent = type;
  return typeLabel;
};

export const createLabel = (doc: Document, node: TreePresentation) => {
  const label = doc.createElement('span');
  label.className = 'lanhu-helper-tree-label';

  const background = node.style?.background || node.style?.backgroundImage || '';
  const backgroundSrc = getBackgroundImageSrc(background);
  const backgroundImageSrc = /^data:image\/svg\+xml(?:;[^,]*)?,/i.test(backgroundSrc) ? '' : backgroundSrc;
  if (backgroundImageSrc && node.type === 'block' && node.children.length > 0) {
    label.appendChild(createTypeLabel(doc, node.type));
    label.appendChild(createBackgroundImage(doc, backgroundImageSrc, node.type));
    return label;
  }

  if (backgroundImageSrc && node.children.length === 0) {
    label.appendChild(createImage(doc, backgroundImageSrc, node.type || 'background'));
    return label;
  }

  if (node.type === 'image') {
    label.appendChild(createImage(doc, node.src || '', node.type));
    return label;
  }

  label.textContent = node.type === 'text' ? String(node.text ?? '') : node.type || 'unknown';
  return label;
};

const createTreeItem = (doc: Document, node: TreePresentation, shallow = false): TreeItem => {
  const item = doc.createElement('li');
  item.className = 'lanhu-helper-tree-item';
  item.dataset.id = node.id || '';
  item.dataset.treeKey = node.treeKey || '';

  const row = doc.createElement('div');
  row.className = 'lanhu-helper-tree-node';

  const toggle = doc.createElement('span');
  toggle.className = `lanhu-helper-tree-toggle ${node.children.length ? 'expanded' : 'leaf'}`;

  const icon = doc.createElement('span');
  icon.className = `lanhu-helper-tree-icon ${node.type || 'unknown'}`;

  const label = createLabel(doc, node);

  const remark = doc.createElement('span');
  remark.className = `lanhu-helper-remark${node.description ? ' has-description' : ''}`;
  remark.title = node.description || '备注';
  remark.textContent = '📝';

  const copy = doc.createElement('span');
  copy.className = 'lanhu-helper-copy';
  copy.title = '复制本级及下级';
  copy.textContent = '📋';

  row.appendChild(toggle);
  row.appendChild(icon);
  row.appendChild(label);
  row.appendChild(remark);
  row.appendChild(copy);
  item.appendChild(row);

  if (!shallow && node.children.length > 0) {
    const childList = doc.createElement('ul');
    for (const child of node.children) {
      childList.appendChild(createTreeItem(doc, child));
    }
    item.appendChild(childList);
  }

  return item;
};

export const createTreeRoot = (doc: Document, nodes: readonly TreePresentation[]) => {
  const root = doc.createElement('ul');
  root.className = 'lanhu-helper-tree';

  for (const node of nodes) {
    root.appendChild(createTreeItem(doc, node));
  }

  return root;
};

// Reuse unchanged rows and image elements rather than rebuilding every subtree.
export const reconcileTreeRoot = (
  doc: Document,
  root: HTMLUListElement,
  nodes: readonly TreePresentation[],
  state: TreePresentationState,
  previousItems: ReadonlyMap<TreeKey, TreeItem> = new Map()
) => {
  const items = new Map<TreeKey, TreeItem>();
  const replaceIfChanged = (parent: HTMLElement, children: TreeItem[]) => {
    if (
      parent.children.length !== children.length ||
      children.some((child, index) => parent.children[index] !== child)
    ) {
      parent.replaceChildren(...children);
    }
  };
  const visit = (node: TreePresentation): TreeItem => {
    const item = previousItems.get(node.treeKey) || createTreeItem(doc, node, true);
    item.dataset.id = node.id || '';
    const row = item.children[0];
    const signature = JSON.stringify([
      node.type,
      node.text,
      node.src,
      node.style?.background,
      node.style?.backgroundImage,
      node.children.length > 0,
    ]);
    if (item.labelSignature !== undefined && item.labelSignature !== signature) {
      row.children[2].replaceWith(createLabel(doc, node));
    }
    item.labelSignature = signature;
    row.children[1].className = `lanhu-helper-tree-icon ${node.type || 'unknown'}`;
    row.classList.toggle('selected', state.selectedKey === node.treeKey);
    const collapsed = state.collapsed.has(node.treeKey);
    row.children[0].className = `lanhu-helper-tree-toggle ${
      node.children.length ? (collapsed ? 'collapsed' : 'expanded') : 'leaf'
    }`;
    const remark = row.children[3] as HTMLSpanElement;
    remark.classList.toggle('has-description', Boolean(node.description?.trim()));
    remark.title = node.description || '备注';
    let childList = item.children[1] as HTMLUListElement | undefined;
    if (node.children.length) {
      if (!childList) {
        childList = doc.createElement('ul');
        item.appendChild(childList);
      }
      childList.style.display = collapsed ? 'none' : '';
      replaceIfChanged(childList, node.children.map(visit));
    } else {
      childList?.remove();
    }
    items.set(node.treeKey, item);
    return item;
  };
  replaceIfChanged(root, nodes.map(visit));
  return items;
};
