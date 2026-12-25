const svgNS = 'http://www.w3.org/2000/svg';
const xlinkNS = 'http://www.w3.org/1999/xlink';

export async function mountCard(task) {
  const card = document.createElement('article');
  card.className = 'export-card';
  card.setAttribute('aria-hidden', 'true');
  card.inert = true;
  function paragraph(runs, role, parent = card, block = {}) {
    const p = document.createElement('p');
    p.className = role;
    const bold = role === 'heading' || runs.every(run => run.bold || !run.text.trim());
    if (bold) p.classList.add('bold');
    if (block.level != null && role !== 'heading') {
      p.classList.add('list-item');
      p.style.setProperty('--level', block.level);
    }
    if (block.marker) {
      const marker = document.createElement('span');
      marker.className = 'marker';
      marker.textContent = block.marker + ' ';
      p.append(marker);
    }
    for (const { text, href, bold: emphasis } of runs) {
      const part = document.createElement(href ? 'a' : 'span');
      if (href) part.href = href;
      if (emphasis && !bold) part.className = 'bold';
      part.textContent = text;
      p.append(part);
    }
    parent.append(p);
  }
  const wiki = task.kind === 'confluence';
  paragraph([{ text: (wiki ? ['Confluence', task.project] : [task.project, '#' + task.id]).filter(Boolean).join(' / ') }], 'project');
  paragraph([{ text: task.title }], 'title');
  if (task.author) paragraph([{ text: 'Автор — ' + task.author }], 'author');
  paragraph([{ text: task.url, href: task.url }], 'source');
  card.append(document.createElement('hr'));
  if (!task.blocks.length) paragraph([{ text: wiki ? 'Страница пуста.' : 'Описание задачи пусто.' }], 'body');
  function appendBlock(block, parent) {
    if (block.kind === 'table') {
      const table = document.createElement('table');
      const tbody = table.createTBody();
      for (const row of block.rows) {
        const tr = tbody.insertRow();
        for (const cell of row) {
          const el = document.createElement(cell.header ? 'th' : 'td');
          el.colSpan = cell.colSpan;
          el.rowSpan = cell.rowSpan;
          tr.append(el);
          for (const item of cell.blocks) appendBlock(item, el);
        }
      }
      parent.append(table);
    } else if (block.kind === 'image' && block.image >= 0) {
      const image = task.images[block.image], img = document.createElement('img');
      img.width = image.width;
      img.height = image.height;
      img.src = image.data;
      img.alt = block.label;
      parent.append(img);
      if (block.href) paragraph([{ text: block.label, href: block.href }], 'body', parent);
    } else paragraph(block.runs, block.kind === 'heading' ? 'heading' : 'body', parent, block);
  }
  for (const block of task.blocks) appendBlock(block, card);
  document.body.append(card);
  try {
    await Promise.all([document.fonts.load('400 16px Inter'), document.fonts.load('600 16px Inter'), document.fonts.load('700 16px Inter'),
      ...Array.from(card.querySelectorAll('img'), img => img.decode())]);
    // Align the first word even when a list reaches two-digit numbers.
    const markers = [...card.querySelectorAll('.list-item > .marker')];
    const widths = markers.map(marker => marker.getBoundingClientRect().width);
    markers.forEach((marker, index) => marker.parentElement.style.setProperty('--marker-width', widths[index] + 'px'));
    return card;
  } catch (error) { card.remove(); throw error; }
}

// Measure the same wrapped lines that the native Figma converter sees.
function forEachLine(node, emit) {
  const range = document.createRange();
  for (let start = 0; start < node.length;) {
    range.setStart(node, start);
    let low = start + 1, high = node.length;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      range.setEnd(node, mid);
      if (range.getClientRects().length <= 1) low = mid;
      else high = mid - 1;
    }
    range.setEnd(node, low);
    const rect = range.getBoundingClientRect();
    if (rect.width) emit(node.data.slice(start, low), rect);
    start = low;
  }
}

export function taskSvg(card, title) {
  const bounds = card.getBoundingClientRect();
  function el(tag, attrs = {}) {
    const node = document.createElementNS(svgNS, tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    return node;
  }
  const svg = el('svg', { width: bounds.width, height: bounds.height, viewBox: '0 0 ' + bounds.width + ' ' + bounds.height });
  const name = el('title');
  name.textContent = title;
  svg.append(name, el('rect', { width: bounds.width, height: bounds.height, fill: '#fff' }));
  for (const child of card.querySelectorAll('p, hr, img, td, th')) {
    const rect = child.getBoundingClientRect(), x = rect.x - bounds.x, y = rect.y - bounds.y;
    if (child.matches('td, th')) {
      const style = getComputedStyle(child);
      svg.append(el('rect', { x, y, width: rect.width, height: rect.height, fill: style.backgroundColor, stroke: style.borderColor }));
    } else if (child.tagName === 'IMG') {
      const image = el('image', { x, y, width: rect.width, height: rect.height });
      image.setAttributeNS(xlinkNS, 'xlink:href', child.src);
      svg.append(image);
    } else if (child.tagName === 'HR') {
      svg.append(el('rect', { x, y, width: rect.width, height: 1, fill: '#d6dce1' }));
    } else {
      const style = getComputedStyle(child);
      const text = el('text', { 'font-family': 'Inter, Segoe UI, sans-serif', 'font-size': style.fontSize,
        'font-weight': style.fontWeight, 'letter-spacing': style.letterSpacing, fill: style.color });
      svg.append(text);
      for (const part of child.children) {
        if (!part.firstChild) continue;
        let target = text;
        if (part.tagName === 'A') {
          target = el('a', { href: part.href, 'text-decoration': 'underline', fill: getComputedStyle(part).color });
          target.setAttributeNS(xlinkNS, 'xlink:href', part.href);
          text.append(target);
        }
        forEachLine(part.firstChild, (value, box) => {
          const span = el('tspan', { x: box.x - bounds.x, y: box.y - bounds.y + parseFloat(style.fontSize) });
          if (part.classList.contains('bold')) span.setAttribute('font-weight', '700');
          span.textContent = value;
          target.append(span);
        });
      }
    }
  }
  return new XMLSerializer().serializeToString(svg);
}
