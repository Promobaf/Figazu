(() => {
  function resolveLink(raw, taskUrl, attachmentBase) {
    if (!raw?.trim()) return '';
    try {
      const url = new URL(raw, attachmentBase && /^_apis\//i.test(raw) ? attachmentBase : taskUrl);
      return !url.username && !url.password && ['https:', 'http:', 'mailto:'].includes(url.protocol) ? url.href : '';
    } catch { return ''; }
  }

  function listNumbers(list) {
    const items = [...list.children].filter(child => child.tagName === 'LI');
    let number = list.reversed && !list.hasAttribute('start') ? items.length : list.start;
    const numbers = new Map();
    for (const item of items) {
      if (item.hasAttribute('value')) number = item.value;
      numbers.set(item, number);
      number += list.reversed ? -1 : 1;
    }
    return numbers;
  }

  const bullets = ['•', '◦', '▪'];

  // Pasted Word lists often arrive as paragraphs with a marker in a separate span.
  function paragraphMarker(runs, wordLevel) {
    const text = runs.map(run => run.text).join('');
    const prefix = /^\s*(\d+[.)]|[•●◦○▪■·]|[o§])\s+/.exec(text);
    if (!prefix || !text.slice(prefix[0].length).trim() || (wordLevel == null && /^[o§]$/.test(prefix[1]))) return null;
    const token = prefix[1];
    let remaining = prefix[0].length;
    while (remaining >= runs[0].text.length) remaining -= runs.shift().text.length;
    if (remaining) runs[0].text = runs[0].text.slice(remaining);
    const level = wordLevel ?? (/[◦○]/.test(token) ? 1 : /[▪■]/.test(token) ? 2 : 0);
    const marker = /^\d/.test(token) ? token : bullets[Math.min(level, 2)];
    return { level, marker };
  }

  function descriptionBlocks(root, taskUrl, attachmentBase, imageBlocks) {
    const blocks = [];
    const lists = [];
    let runs = [], style = 'body', bold = false, item = null, wordLevel;
    function append(text, href = '') {
      if (!text) return;
      if (runs.length && runs.at(-1).href === href && runs.at(-1).bold === bold) runs.at(-1).text += text;
      else runs.push({ text, href, bold });
    }
    function appendText(text, href) {
      if (href) { append(text, href); return; }
      let last = 0;
      for (const match of text.matchAll(/\b(?:https?:\/\/|mailto:)[^\s<>"«»]+/gi)) {
        let raw = match[0].replace(/[.,;:!?…]+$/, '');
        while (raw.endsWith(')') && raw.split(')').length > raw.split('(').length) raw = raw.slice(0, -1);
        append(text.slice(last, match.index));
        append(raw, resolveLink(raw, taskUrl, attachmentBase));
        last = match.index + raw.length;
      }
      append(text.slice(last));
    }
    function flush(preformatted = false) {
      if (!preformatted) {
        while (runs.length && !runs[0].text.trim()) runs.shift();
        while (runs.length && !runs.at(-1).text.trim()) runs.pop();
        if (runs.length) {
          runs[0].text = runs[0].text.trimStart();
          runs.at(-1).text = runs.at(-1).text.trimEnd();
        }
      }
      const manual = !item && !preformatted && runs.length ? paragraphMarker(runs, wordLevel) : null;
      const visible = runs.filter(run => run.text.trim());
      if (visible.length) {
        const emphasized = visible.every(run => run.bold);
        const numbered = item ? item.ordered : manual && /^\d/.test(manual.marker);
        const topLevel = (item?.level ?? manual?.level ?? 0) === 0;
        const section = style === 'heading' || (emphasized && ((!item && !manual) || (numbered && topLevel)));
        const block = { kind: section ? 'heading' : 'body', runs };
        if (manual) Object.assign(block, manual);
        if (item) {
          block.level = item.level;
          if (item.marker) {
            block.marker = item.marker;
            item.marker = '';
            item.section = section;
          }
        }
        blocks.push(block);
      }
      runs = [];
    }
    function visit(node, href = '') {
      if (node.nodeType === Node.TEXT_NODE) {
        appendText(node.data.replace(/\s+/g, ' '), href);
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE || node.hidden || node.getAttribute('aria-hidden') === 'true') return;
      const tag = node.tagName;
      if (['SCRIPT','STYLE','TEMPLATE','IFRAME','OBJECT','SVG','NOSCRIPT','HEAD','BUTTON','INPUT','TEXTAREA','SELECT','NAV'].includes(tag)) return;
      if (node.matches('[role="toolbar"],[role="navigation"],[data-fabric-editor-ignore],.heading-anchor-wrapper')) return;
      if (tag === 'A') href = resolveLink(node.getAttribute('href'), taskUrl, attachmentBase);
      if (tag === 'BR') { flush(); return; }
      if (tag === 'IMG') {
        flush();
        const src = node.getAttribute('data-image-src') || node.getAttribute('data-src') || node.currentSrc || node.getAttribute('src') || '';
        const inline = /^data:image\/(png|jpeg|webp|gif|bmp);base64,/i.test(src);
        const image = { kind: 'image', src: inline ? src : resolveLink(src, taskUrl, attachmentBase), label: node.alt || 'Изображение', href };
        blocks.push(image);
        imageBlocks.push(image);
        return;
      }
      if (tag === 'TABLE') {
        flush();
        if (node.caption) visit(node.caption, href);
        flush();
        const rows = [...node.rows].map(row => [...row.cells].map(cell => ({
          header: cell.tagName === 'TH', colSpan: cell.colSpan, rowSpan: cell.rowSpan,
          blocks: descriptionBlocks(cell, taskUrl, attachmentBase, imageBlocks)
        })));
        if (rows.some(row => row.length)) blocks.push({ kind: 'table', rows });
        return;
      }
      if (tag === 'PRE' && !node.querySelector('a')) {
        flush();
        for (const text of node.textContent.split(/\r?\n/)) { appendText(text, href); flush(true); }
        return;
      }
      const heading = /^H[1-6]$/.test(tag);
      const list = tag === 'UL' || tag === 'OL';
      const boundary = heading || list || ['P','DIV','LI','TR','BLOCKQUOTE','SECTION'].includes(tag);
      if (boundary) flush();
      const previousStyle = style;
      const previousBold = bold;
      const previousItem = item;
      const previousWordLevel = wordLevel;
      if (tag === 'P' || tag === 'DIV') {
        const level = /mso-list:[^;]*\blevel(\d+)/i.exec(node.getAttribute('style') || '');
        if (level) wordLevel = Math.max(0, Number(level[1]) - 1);
      }
      const weight = node.style?.fontWeight;
      if (weight) bold = weight === 'bold' || weight === 'bolder' || Number(weight) >= 600;
      else if (tag === 'STRONG' || tag === 'B') bold = true;
      if (heading) style = 'heading';
      if (list) {
        const level = item ? item.level + (item.section ? 0 : 1) : lists.length;
        const numbers = tag === 'OL' ? listNumbers(node) : null;
        const type = node.style.listStyleType || node.getAttribute('type');
        const explicit = ['disc', 'circle', 'square'].indexOf(type);
        const bullet = bullets[explicit >= 0 ? explicit : Math.min(level, 2)];
        lists.push({ level, numbers, bullet });
        item = null;
      }
      if (tag === 'LI') {
        const current = lists.at(-1);
        const number = current?.numbers?.get(node);
        item = { level: current?.level ?? 0, ordered: number != null, marker: number != null ? number + '.' : current?.bullet || '•' };
      }
      for (const child of node.childNodes) visit(child, href);
      if (tag === 'A' && href && !node.textContent.trim() && !node.querySelector('img')) append(href, href);
      if (boundary) flush();
      if (list) lists.pop();
      item = previousItem;
      style = previousStyle;
      bold = previousBold;
      wordLevel = previousWordLevel;
    }
    if ((root.nodeType === Node.DOCUMENT_FRAGMENT_NODE || root.tagName === 'BODY') && !root.childElementCount) {
      for (const text of root.textContent.split(/\r?\n/)) { appendText(text); flush(); }
      return blocks;
    }
    for (const child of root.childNodes) visit(child);
    flush();
    return blocks;
  }

  const readOptions = () => ({ credentials: 'same-origin', mode: 'same-origin', redirect: 'error', signal: AbortSignal.timeout(20000) });

  async function readImage(src, allowImage) {
    const url = new URL(src);
    const inline = url.protocol === 'data:';
    if (!inline && !allowImage(url)) throw new Error('Внешнее изображение');
    const response = await fetch(url, inline ? {} : readOptions());
    if (!response.ok) throw new Error('Не удалось прочитать изображение');
    const bitmap = await createImageBitmap(await response.blob());
    try {
      const ratio = Math.min(1, 1440 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
      canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return { data: canvas.toDataURL('image/png'), width: canvas.width, height: canvas.height };
    } finally { bitmap.close(); }
  }

  async function readContent(content, url, allowImage, attachmentBase) {
    // Read text and attributes from a detached document. Never attach the source HTML.
    const root = typeof content === 'string' ? new DOMParser().parseFromString(content, 'text/html').body : content;
    const imageBlocks = [];
    const blocks = descriptionBlocks(root, url, attachmentBase, imageBlocks);
    const images = [];
    const bySource = new Map();
    let remaining = 16 * 1024 * 1024, missing = 0;
    for (const block of imageBlocks) {
      const src = block.src;
      delete block.src;
      if (!bySource.has(src)) {
        let index = -1;
        try {
          if (remaining > 0) {
            const image = await readImage(src, allowImage);
            if (image.data.length <= remaining) {
              index = images.push(image) - 1;
            }
          }
        } catch { /* Keep a caption and the original URL for unavailable images. */ }
        bySource.set(src, index);
      }
      const index = bySource.get(src);
      block.image = index >= 0 && images[index].data.length <= remaining ? index : -1;
      if (block.image >= 0) remaining -= images[index].data.length;
      if (block.image < 0) {
        missing++;
        block.runs = [{ text: block.label, href: block.href }];
        if (/^https?:/i.test(src)) block.runs.push({ text: ' — ' }, { text: src, href: src });
      }
    }
    return { blocks, images, missing };
  }

  globalThis.figazuContent = { readContent, readOptions, listNumbers };
})();
