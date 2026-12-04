import { parse } from 'parse5';
import { DecodingMode, EntityDecoder, htmlDecodeTree } from 'entities/decode';
import { javascript, stylesheet, jsonSource } from './syntax.mjs';

function attribute(raw, start) {
  const offset = raw.match(/^[^=]+?\s*=\s*['"]?/)?.[0].length;
  if (!offset) return null;
  const quote = raw[offset - 1];
  const value = raw.slice(offset, (quote === '"' || quote === "'") && raw.endsWith(quote) ? -1 : undefined);
  const positions = [start + offset];
  let text = '', decoded = '';
  const decoder = new EntityDecoder(htmlDecodeTree, cp => { decoded += String.fromCodePoint(cp); });
  for (let i = 0; i < value.length;) {
    let n = 1;
    decoded = value[i];
    if (decoded === '&') {
      decoded = '';
      decoder.startEntity(DecodingMode.Attribute);
      n = decoder.write(value, i + 1);
      if (n < 0) n = decoder.end();
      if (!n) { n = 1; decoded = '&'; }
    } else if (decoded === '\r') {
      n = value[i + 1] === '\n' ? 2 : 1;
      decoded = '\n';
    }
    i += n;
    text += decoded;
    for (let j = 0; j < decoded.length; j++) positions.push(start + offset + i);
  }
  return { text, pos: i => positions[i] };
}

function scriptGrammar(type) {
  const mime = type.toLowerCase().split(';')[0].trim();
  if (['application/json', 'application/ld+json', 'importmap', 'speculationrules'].includes(mime)) return jsonSource;
  if (!mime || mime === 'module' || /^(text|application)\/(x-)?(java|ecma)script(?:1\.\d)?$/.test(mime)) return javascript;
  return null;
}

export function markup(source, add) {
  const stack = [parse(source, { sourceCodeLocationInfo: true })];
  while (stack.length) {
    const node = stack.pop(), loc = node.sourceCodeLocation;
    if (node.content) stack.push(node.content);
    for (const child of node.childNodes || []) stack.push(child);
    if (!loc) continue;
    if (node.nodeName === '#comment' && source.startsWith('<!--', loc.startOffset)) add(loc.startOffset, loc.endOffset, 'html');
    const type = node.attrs?.find(a => a.name === 'type')?.value || '';
    const bodyGrammar = node.tagName === 'script' ? scriptGrammar(type) : node.tagName === 'style' && (!type || /^text\/css(?:;|$)/i.test(type)) ? stylesheet : null;
    if (bodyGrammar && loc.startTag) {
      const start = loc.startTag.endOffset, end = loc.endTag?.startOffset ?? loc.endOffset;
      bodyGrammar(source.slice(start, end), (a, b, kind) => add(start + a, start + b, kind));
    }
    for (const [name, at] of Object.entries(loc.attrs || {})) {
      if (name !== 'style' && !/^on[a-z]+$/.test(name)) continue;
      const attr = attribute(source.slice(at.startOffset, at.endOffset), at.startOffset);
      if (!attr) continue;
      const report = (a, b, kind) => add(attr.pos(a), attr.pos(b), kind);
      if (name === 'style') stylesheet(attr.text, report);
      else javascript(attr.text, report, undefined, { handler: true });
    }
  }
}
