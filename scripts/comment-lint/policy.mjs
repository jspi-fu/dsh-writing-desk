const vendoredFiles = new Set([
  'browser-extension/packages/extension/src/lib/reader/Readability.js',
  'browser-extension/packages/extension/src/lib/reader/reader.js'
]);

const directivePatterns = [
  /^#!/,
  /^<reference\b/,
  /^@ts-(?:ignore|expect-error|nocheck|check)\b/,
  /^eslint-(?:disable|enable)(?:-next-line|-line)?\b/,
  /^eslint-env\b/,
  /^global\s/,
  /^prettier-ignore\b/,
  /^biome-ignore\b/,
  /^deno-lint-ignore\b/,
  /^(?:c8|v8|istanbul)\s+ignore\b/,
  /^@vite-ignore\b/,
  /^@jsx(?:ImportSource|Runtime|Fragment)?\b/,
  /^#\s*sourceMappingURL=/,
  /^#\s*sourceURL=/,
  /^SPDX-(?:License-Identifier|FileCopyrightText):/i,
  /^@__PURE__$/,
  /^webpack[A-Z]\w*:/,
  /^#(?:region|endregion)\b/
];

export const isVendoredFile = (path) => vendoredFiles.has(path);

export function isMachineDirective(comment) {
  if (comment.kind === 'shebang') return true;
  const withoutMarkers = comment.kind === 'block'
    ? comment.text.replace(/^\/\*+/, '').replace(/\*+\/$/, '')
    : comment.text.replace(/^\/\/+/, '');
  const text = withoutMarkers
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*\*\s?/, '').trim())
    .filter(Boolean)
    .join('\n')
    .trim();
  return directivePatterns.some((pattern) => pattern.test(text));
}
