// Small document model for exercising the production plugin in an opaque browser iframe.
let nextId = 0;
const nodes = new Map();
class TestNode {
  constructor(type) {
    this.id = String(++nextId);
    nodes.set(this.id, this);
    this.type = type;
    this.name = type;
    this.children = [];
    this.data = new Map();
    this.links = [];
    this.x = this.y = 0;
    this.width = this.height = 100;
  }
  setPluginData(key, value) { this.data.set(key, value); }
  getPluginData(key) { return this.data.get(key) || ''; }
  resize(w, h) { this.width = w; this.height = h; }
  set gridRowCount(count) { this.gridRowSizes = Array.from({ length: count }, () => ({ type: 'FLEX' })); }
  get gridRowCount() { return this.gridRowSizes.length; }
  appendChildAt(node, row, column) {
    if (this.layoutMode !== 'GRID' || row < 0 || row >= this.gridRowCount || column < 0 || column >= this.gridColumnCount)
      throw Error('Invalid grid cell');
    if (this.children.some(cell => row >= cell.gridRowAnchorIndex && row < cell.gridRowAnchorIndex + cell.gridRowSpan &&
        column >= cell.gridColumnAnchorIndex && column < cell.gridColumnAnchorIndex + cell.gridColumnSpan))
      throw Error('Grid cell already occupied');
    this.appendChild(node);
    node.gridRowAnchorIndex = row;
    node.gridColumnAnchorIndex = column;
  }
  insertChild(index, n) {
    if (n.parent) n.parent.children.splice(n.parent.children.indexOf(n), 1);
    this.children.splice(index, 0, n);
    n.parent = this;
  }
  appendChild(n) { this.insertChild(this.children.length, n); }
  remove() {
    for (const child of [...this.children]) child.remove();
    this.parent.children.splice(this.parent.children.indexOf(this), 1);
    nodes.delete(this.id);
    this.removed = true;
  }
  loadAsync() { return Promise.resolve(); }
  setRangeHyperlink(a, b, target) { this.links.push([this.characters.slice(a, b), target.value]); }
  setRangeFontName() {}
  setRangeFills() {}
  setRangeTextDecoration() {}
}
const root = new TestNode('DOCUMENT');
function create(parent, type) { const n = new TestNode(type); parent.appendChild(n); return n; }
window.figma = {
  root, currentPage: create(root, 'PAGE'),
  clientStorage: {
    values: new Map(),
    async getAsync(key) { return this.values.get(key); },
    async setAsync(key, value) { this.values.set(key, value); }
  },
  createPage() {
    if (window.pageLimit) throw Error('The Starter plan only comes with 3 pages.');
    return create(root, 'PAGE');
  },
  createText: () => create(figma.currentPage, 'TEXT'),
  createFrame: () => create(figma.currentPage, 'FRAME'),
  createRectangle: () => create(figma.currentPage, 'RECTANGLE'),
  loadFontAsync: async () => {},
  createImage(bytes) { if (bytes[0] !== 137 || bytes[1] !== 80) throw Error('Expected PNG'); return { hash: 'test-png' }; },
  setCurrentPageAsync: async page => { figma.currentPage = page; },
  getNodeByIdAsync: async id => nodes.get(id),
  viewport: { scrollAndZoomIntoView() {}, zoom: 1 }, notify() {},
  ui: {
    resize(w, h) { const el = document.querySelector('iframe'); el.width = w; el.height = h; },
    postMessage(msg) { document.querySelector('iframe').contentWindow.postMessage({ pluginMessage: msg }, '*'); }
  },
  showUI(html) {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-scripts');
    iframe.style.border = '0';
    iframe.srcdoc = html;
    iframe.width = 400;
    document.body.appendChild(iframe);
    window.addEventListener('message', e => {
      if (e.source === iframe.contentWindow && e.data.pluginMessage) figma.ui.onmessage(e.data.pluginMessage);
    });
  }
};
window.inspectDocument = () => ({
  pages: root.children.length, name: figma.currentPage.name,
  text: [...nodes.values()].filter(n => n.type === 'TEXT').map(n => n.characters),
  links: [...nodes.values()].flatMap(n => n.links),
  images: [...nodes.values()].filter(n => n.type === 'RECTANGLE').map(n => [n.width, n.height]),
  frameId: figma.currentPage.getPluginData('azureFrameId')
});
