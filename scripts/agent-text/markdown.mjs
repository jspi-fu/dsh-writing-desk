export function splitLines(text) {
  return text.split(/\r?\n/);
}

const fencePattern = /^\s*(`{3,}|~{3,})(.*)$/;

function inlineCodeSpans(line) {
  const spans = [];
  let index = 0;
  while (index < line.length) {
    if (line[index] !== '`' || (index > 0 && line[index - 1] === '\\')) {
      index += 1;
      continue;
    }
    let size = 0;
    while (line[index + size] === '`') size += 1;
    const opener = index;
    const closer = line.indexOf('`'.repeat(size), opener + size);
    if (closer === -1) {
      index += size;
      continue;
    }
    spans.push({ from: opener, to: closer + size, text: line.slice(opener + size, closer) });
    index = closer + size;
  }
  return spans;
}

export function stripCode(text) {
  const output = [];
  let fence = null;
  for (const line of splitLines(text)) {
    const fenceMatch = line.match(fencePattern);
    if (fenceMatch) {
      if (fence === null) {
        fence = fenceMatch[1][0];
        output.push(' '.repeat(line.length));
        continue;
      }
      if (fenceMatch[1][0] === fence) {
        fence = null;
        output.push(' '.repeat(line.length));
        continue;
      }
    }
    if (fence !== null) {
      output.push(' '.repeat(line.length));
      continue;
    }
    const characters = [...line];
    for (const span of inlineCodeSpans(line)) {
      for (let i = span.from; i < span.to; i += 1) characters[i] = ' ';
    }
    output.push(characters.join(''));
  }
  return output;
}

export function codeSpans(text) {
  const spans = [];
  let fence = null;
  splitLines(text).forEach((line, index) => {
    const fenceMatch = line.match(fencePattern);
    if (fenceMatch) {
      if (fence === null) fence = fenceMatch[1][0];
      else if (fenceMatch[1][0] === fence) fence = null;
      return;
    }
    if (fence !== null) return;
    for (const span of inlineCodeSpans(line)) spans.push({ line: index + 1, text: span.text });
  });
  return spans;
}

export function links(text) {
  const found = [];
  stripCode(text).forEach((line, index) => {
    const regex = /!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
    let match;
    while ((match = regex.exec(line))) found.push({ line: index + 1, target: match[1] });
  });
  return found;
}

export function headings(text) {
  const found = [];
  stripCode(text).forEach((line, index) => {
    const match = line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (match) found.push({ line: index + 1, depth: match[1].length, text: match[2].trim() });
  });
  return found;
}

export function frontmatter(text) {
  const lines = splitLines(text);
  if ((lines[0] ?? '').trim() !== '---') return { present: false, entries: [] };
  let close = -1;
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i].trim() === '---') {
      close = i;
      break;
    }
  }
  if (close === -1) return { present: true, unclosed: true, entries: [] };
  const entries = [];
  for (let i = 1; i < close; i += 1) {
    const match = lines[i].match(/^([A-Za-z][A-Za-z0-9_-]*):(.*)$/);
    if (!match) continue;
    const entryLine = i + 1;
    let value = match[2].trim();
    if (value === '' || /^[|>][+-]?$/.test(value)) {
      const block = [];
      let cursor = i + 1;
      while (cursor < close && (/^\s+\S/.test(lines[cursor]) || lines[cursor].trim() === '')) {
        if (lines[cursor].trim() !== '') block.push(lines[cursor].trim());
        cursor += 1;
      }
      value = block.join(' ');
      i = cursor - 1;
    }
    if (value.length >= 2 && /^(['"]).*\1$/.test(value)) value = value.slice(1, -1);
    entries.push({ key: match[1], value, line: entryLine });
  }
  return { present: true, unclosed: false, entries, endLine: close + 1 };
}

export function fenceBalance(text) {
  let open = null;
  const lines = splitLines(text);
  for (let i = 0; i < lines.length; i += 1) {
    const match = lines[i].match(fencePattern);
    if (!match) continue;
    const marker = match[1];
    if (open === null) open = { character: marker[0], size: marker.length, line: i + 1 };
    else if (marker[0] === open.character && marker.length >= open.size) open = null;
  }
  return { balanced: open === null, openLine: open?.line ?? 0 };
}
