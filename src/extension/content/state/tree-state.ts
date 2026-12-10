// Panel identity and edits belong to the extension, never to the design engine.
// The minimal recursive shape lets state retain every caller-owned output field.
export interface TreeStateNode {
  treeKey: string;
  id?: string;
  description?: string;
  children?: TreeStateNode[];
}

export interface TreeState<Node extends TreeStateNode> {
  designKey: string | null;
  tree: Node[];
  nodes: Map<string, TreeStateNode>;
  parents: Map<string, string>;
  byId: Map<string, string[]>;
  descriptions: Map<string, string>;
  collapsed: Set<string>;
  selectedKey: string;
  scrollTop: number;
  replace(tree: Node[], designKey: string): Node[];
  reindex(): void;
  describe(key: string, description: string): boolean;
  path(key: string): string[];
}

export const createTreeState = <Node extends TreeStateNode>(): TreeState<Node> => ({
  designKey: null,
  tree: [],
  nodes: new Map(),
  parents: new Map(),
  byId: new Map(),
  descriptions: new Map(),
  collapsed: new Set(),
  selectedKey: '',
  scrollTop: 0,

  replace(tree, designKey) {
    if (this.designKey !== designKey) {
      this.descriptions.clear();
      this.collapsed.clear();
      this.selectedKey = '';
      this.scrollTop = 0;
    }
    this.designKey = designKey;
    this.tree = tree;
    this.reindex();
    return this.tree;
  },

  reindex() {
    this.nodes.clear();
    this.parents.clear();
    this.byId.clear();
    const visit = (nodes: TreeStateNode[], parentKey = ''): void => {
      for (const node of nodes) {
        const key = node.treeKey;
        this.nodes.set(key, node);
        this.parents.set(key, parentKey);
        if (node.id) {
          const keys = this.byId.get(node.id);
          if (keys) keys.push(key);
          else this.byId.set(node.id, [key]);
        }
        if (this.descriptions.has(key)) node.description = this.descriptions.get(key);
        visit(node.children || [], key);
      }
    };
    visit(this.tree);
    if (!this.nodes.has(this.selectedKey)) this.selectedKey = '';
  },

  describe(key, description) {
    const node = this.nodes.get(key);
    if (!node) return false;
    this.descriptions.set(key, description);
    node.description = description;
    return true;
  },

  path(key) {
    const path: string[] = [];
    while (this.nodes.has(key)) {
      path.unshift(key);
      key = this.parents.get(key) ?? '';
    }
    return path;
  },
});
