import { createFigmaConverter, composeClipboardHtml, encodeFigmaData, inflateSync, zipSync } from './vendor/figma.js';

const { runtime } = globalThis.browser ?? globalThis.chrome;
const converter = createFigmaConverter({
  layout: 'absolute', trace: true,
  async fontLoader({ weight }) {
    const face = Number(weight) >= 700 ? 'Bold' : Number(weight) >= 600 ? 'SemiBold' : 'Regular';
    const response = await fetch(runtime.getURL('vendor/Inter-' + face + '.woff2'));
    if (!response.ok) throw new Error('Не удалось открыть шрифт расширения.');
    return { bytes: await response.arrayBuffer() };
  }
});

// A flattened paragraph only contains the outlines of its base font. Collect the
// bold variants in the same conversion so the blob references also work offline.
function addBoldSample(plain) {
  const letters = new Set();
  for (const part of plain.querySelectorAll('p > .bold')) {
    for (const character of part.textContent) if (character.trim()) letters.add(character);
  }
  if (!letters.size) return;
  const sample = document.createElement('p');
  sample.className = 'body bold';
  sample.style.cssText = 'position:absolute; left:0; top:0; white-space:nowrap; width:max-content';
  sample.textContent = [...letters].join('');
  plain.append(sample);
  return sample;
}

function extractBoldSample(scene, sample) {
  if (!sample) return;
  const index = scene.nodeChanges.findLastIndex(node => node.type === 'TEXT' && node.textData.characters === sample.textContent);
  if (index < 0) throw new Error('Не удалось подготовить жирное начертание.');
  const [node] = scene.nodeChanges.splice(index, 1);
  const { glyphs, fontMetaData } = node.derivedTextData;
  return { font: node.fontName, metadata: fontMetaData[0],
    glyphs: new Map(Array.from(sample.textContent, (letter, i) => [letter, glyphs[i]])) };
}

function applyParagraphStyles(node, paragraph, boldSample) {
  const { characters } = node.textData;
  const raw = paragraph.textContent;
  const styleIDs = Array(characters.length).fill(0);
  const styles = [];
  let offset = raw.trimStart().length - raw.length;
  for (const part of paragraph.children) {
    const start = offset;
    offset += part.textContent.length;
    const link = part.tagName === 'A';
    const bold = part.classList.contains('bold');
    if ((!link && !bold) || !part.textContent.trim()) continue;
    const styleID = styles.length + 1;
    const style = { styleID };
    if (bold) style.fontName = boldSample.font;
    if (link) {
      const rgb = getComputedStyle(part).color.match(/\d+/g).map(value => Number(value) / 255);
      style.hyperlink = { url: part.href, openInNewTab: true };
      style.textDecoration = 'UNDERLINE';
      style.fillPaints = [{ ...node.fillPaints[0], color: { r: rgb[0], g: rgb[1], b: rgb[2], a: 1 } }];
    }
    styles.push(style);
    styleIDs.fill(styleID, Math.max(0, start), Math.min(characters.length, offset));
  }
  if (styles.length === 1 && styleIDs.every(id => id === 1)) {
    const { styleID, ...style } = styles[0];
    Object.assign(node, style);
  } else if (styles.length) {
    node.textData.characterStyleIDs = styleIDs;
    node.textData.styleOverrideTable = styles;
  }

  // Use the styled paragraph for line breaks and glyph positions. Flattening it
  // changes the width of bold words and removes the hanging indent on list items.
  const layout = node.derivedTextData;
  if (layout.glyphs.length !== Array.from(characters).length) throw new Error('Не удалось сохранить все символы абзаца.');
  if (styles.some(style => style.fontName)) layout.fontMetaData.push(boldSample.metadata);
  const firstLine = layout.baselines[0];
  const bounds = paragraph.getBoundingClientRect();
  const range = document.createRange();
  layout.baselines = [];
  layout.hyperlinkBoxes = [];
  layout.decorations = [];
  const offsets = Array(characters.length).fill(0);
  let character = raw.trimStart().length - raw.length;
  let glyphIndex = 0, line, box, lastStyle;
  for (const part of paragraph.children) {
    let index = 0;
    for (const letter of part.textContent) {
      const start = index;
      index += letter.length;
      if (character < 0 || character >= characters.length) {
        character += letter.length;
        continue;
      }
      range.setStart(part.firstChild, start);
      range.setEnd(part.firstChild, index);
      const rect = range.getBoundingClientRect();
      const x = rect.left - bounds.left;
      const lineY = Math.round((rect.top - bounds.top) / firstLine.lineHeight) * firstLine.lineHeight;
      if (!line || line.lineY !== lineY) {
        line = { ...firstLine, lineY, firstCharacter: character, position: { x, y: firstLine.position.y + lineY } };
        layout.baselines.push(line);
        lastStyle = 0;
      }
      const glyph = layout.glyphs[glyphIndex++];
      const id = styleIDs[character];
      const style = styles[id - 1];
      glyph.firstCharacter = character;
      glyph.position = { x, y: line.position.y };
      glyph.advance = rect.width / glyph.fontSize;
      if (style?.fontName && boldSample.glyphs.has(letter)) glyph.commandsBlob = boldSample.glyphs.get(letter).commandsBlob;
      character += letter.length;
      line.endCharacter = character;
      line.width = x + rect.width - line.position.x;
      offsets.fill(x, glyph.firstCharacter, character);
      if (id) glyph.styleID = node.textData.characterStyleIDs ? id : 0;
      if (style?.hyperlink) {
        if (id !== lastStyle) {
          box = { x, y: lineY, w: 0, h: line.lineHeight };
          layout.hyperlinkBoxes.push({ ...style.hyperlink, bounds: box });
          layout.decorations.push({ styleID: glyph.styleID, rects: [
            { x: box.x, y: line.position.y + 1, w: 0, h: 1 }
          ] });
        }
        box.w = x + rect.width - box.x;
        layout.decorations.at(-1).rects[0].w = box.w;
      }
      lastStyle = id;
    }
  }
  layout.logicalIndexToCharacterOffsetMap = offsets;
  layout.layoutSize = { x: Math.max(...layout.baselines.map(line => line.position.x + line.width)), y: bounds.height };
}

export async function figmaScene(card, name) {
  // Inline DOM elements make the converter emit a layer for each wrapped fragment.
  const plain = card.cloneNode(true);
  const originals = card.querySelectorAll('p');
  const measured = new Set();
  const sample = addBoldSample(plain);
  plain.querySelectorAll('p').forEach((p, index) => {
    if (p === sample) return;
    const original = originals[index];
    const height = original.getBoundingClientRect().height;
    if (p.querySelector('a, .bold') || (p.classList.contains('list-item') && height > parseFloat(getComputedStyle(original).lineHeight))) {
      // Prevent the converter from dropping spaces at its own line breaks.
      measured.add(original);
      p.style.height = height + 'px';
      p.style.whiteSpace = 'pre';
    }
    p.textContent = p.textContent;
  });
  // Keep the measurement host offscreen and the exported content at the frame origin.
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed; left:-10000px; top:0';
  plain.style.cssText = 'position:relative; left:0; top:0';
  host.append(plain);
  document.body.append(host);
  try {
    const { width, height } = plain.getBoundingClientRect();
    const { document: scene, trace } = await converter.convert({ element: plain, width, height, name });
    const boldSample = extractBoldSample(scene, sample);
    const nodes = new Map(scene.nodeChanges.map(node => [node.guid.localID, node]));
    const paragraphs = new Set(originals);
    for (const entry of trace.entries) {
      const node = nodes.get(entry.guid.localID);
      if (!node) continue;
      if (entry.domPath === ':scope') node.horizontalConstraint = 'STRETCH';
      if (node.type !== 'TEXT') continue;
      const p = card.querySelector(entry.domPath.replace(/::text\[\d+\]$/, ''));
      if (!paragraphs.delete(p) || node.textData.characters !== p.textContent.trim()) {
        throw new Error('Не удалось перенести абзац целиком.');
      }
      node.textAutoResize = 'HEIGHT';
      node.horizontalConstraint = 'STRETCH';
      if (measured.has(p)) applyParagraphStyles(node, p, boldSample);
    }
    if ([...paragraphs].some(p => p.textContent.trim())) throw new Error('Не удалось перенести все абзацы.');
    return scene;
  } finally { host.remove(); }
}

export function figmaHtml(scene) {
  const { base64 } = encodeFigmaData(scene);
  return composeClipboardHtml(base64, { dataType: 'scene', fileKey: scene.pasteFileKey, pasteID: scene.pasteID });
}

// The .fig document chunk uses a Zstandard frame with a declared content size.
// Raw blocks need no WASM runtime and are at most 128 KiB each.
function zstdFrame(bytes) {
  const blockSize = 128 * 1024;
  const result = new Uint8Array(9 + bytes.length + 3 * Math.max(1, Math.ceil(bytes.length / blockSize)));
  result.set([0x28, 0xb5, 0x2f, 0xfd, 0xa0]);
  new DataView(result.buffer).setUint32(5, bytes.length, true);
  let offset = 9, start = 0;
  do {
    const block = bytes.subarray(start, start + blockSize);
    start += block.length;
    const header = block.length * 8 + Number(start === bytes.length);
    result.set([header & 255, (header >>> 8) & 255, header >>> 16], offset);
    result.set(block, offset + 3);
    offset += 3 + block.length;
  } while (start < bytes.length);
  return result;
}

export async function figmaFile(scene, name) {
  const nodes = scene.nodeChanges.map(node => node.type === 'CANVAS' ? { ...node, name, backgroundEnabled: true,
    backgroundColor: { r: .94, g: .94, b: .94, a: 1 } } : node);
  const lastId = nodes.reduce((max, node) => Math.max(max, node.guid.localID), 0);
  nodes.push({ ...nodes.find(node => node.type === 'CANVAS'), guid: { sessionID: 0, localID: lastId + 1 },
    parentIndex: { guid: { sessionID: 0, localID: 0 }, position: '~' }, name: 'Internal Only Canvas', visible: false, internalOnly: true });
  const { figBytes } = encodeFigmaData({ type: 'NODE_CHANGES', nodeChanges: nodes, blobs: scene.blobs });
  const chunkOffset = 16 + new DataView(figBytes.buffer, figBytes.byteOffset).getUint32(12, true);
  const message = zstdFrame(inflateSync(figBytes.subarray(chunkOffset + 4)));
  const canvas = new Uint8Array(chunkOffset + 4 + message.length);
  canvas.set(figBytes.subarray(0, chunkOffset));
  new DataView(canvas.buffer).setUint32(chunkOffset, message.length, true);
  canvas.set(message, chunkOffset + 4);
  const files = {
    'canvas.fig': canvas,
    'meta.json': new TextEncoder().encode(JSON.stringify({ file_name: name, version: '1' })),
    'thumbnail.png': new Uint8Array(await (await fetch(runtime.getURL('icon128.png'))).arrayBuffer())
  };
  for (const node of nodes) for (const paint of node.fillPaints || []) {
    if (paint.type === 'IMAGE' && paint.image) {
      const { hash, dataBlob } = paint.image;
      const hex = Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('');
      files['images/' + hex] = new Uint8Array(scene.blobs[dataBlob].bytes);
    }
  }
  return new Blob([zipSync(files, { level: 0 })], { type: 'application/octet-stream' });
}
