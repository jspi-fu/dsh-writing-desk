import { parse as parseJS } from '@babel/parser';
import { parser as css } from '@lezer/css';
import { parser as python } from '@lezer/python';
import { parser as yaml } from '@lezer/yaml';
import { visit } from 'jsonc-parser';
import { createSourceIndex, parse as parseSh, walk } from 'sh-syntax/sync';

export function javascript(source, add, cover, { ts, jsx, dts, handler } = {}) {
  const plugins = [];
  if (ts) plugins.push(['typescript', { dts }]);
  if (jsx) plugins.push('jsx');
  const ast = parseJS(source, { sourceType: 'unambiguous', plugins, allowReturnOutsideFunction: handler });
  for (const c of ast.comments) add(c.start, c.end, c.type === 'CommentBlock' ? 'block' : 'line');
  const hashbang = ast.program.interpreter;
  if (hashbang) add(hashbang.start, hashbang.end, 'shebang');
  if (!jsx || !ast.comments.length) return;
  const stack = [ast.program];
  while (stack.length) {
    const node = stack.pop();
    if (node.type === 'JSXExpressionContainer' && node.expression.type === 'JSXEmptyExpression' && node.expression.innerComments?.length) {
      cover(node.start, node.end);
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) {
        for (const child of value) if (child?.type) stack.push(child);
      } else if (value?.type) stack.push(value);
    }
  }
}

export function stylesheet(source, add) {
  css.parse(source).iterate({ enter(n) { if (n.name === 'Comment') add(n.from, n.to, 'block'); } });
}

export function yamlSource(source, add) {
  yaml.parse(source).iterate({ enter(n) {
    if (n.type.isError) throw new Error(`YAML parse error at offset ${n.from}`);
    if (n.name === 'Comment') add(n.from, n.to, 'line');
  } });
}

export function jsonSource(source, add) {
  visit(source, { onComment(from, length) { add(from, from + length, source[from + 1] === '*' ? 'block' : 'line'); },
    onError(code, from) { throw new Error(`JSONC parse error ${code} at offset ${from}`); }
  }, { allowTrailingComma: true, allowEmptyContent: true });
}

function isTextLiteral(node, source) {
  if (node.name === 'String') return /^[ur]?["']/i.test(source.slice(node.from, node.from + 2));
  if (node.name !== 'ParenthesizedExpression' && node.name !== 'ContinuedString') return false;
  const parts = [];
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (!['(', ')', 'Comment'].includes(child.name)) parts.push(child);
  }
  return parts.length > 0 && parts.every(child => isTextLiteral(child, source));
}

export function pythonSource(source, add) {
  python.parse(source).iterate({ enter(n) {
    if (n.type.isError) throw new Error(`Python parse error at offset ${n.from}`);
    if (n.name === 'Comment') add(n.from, n.to, n.from === 0 && source.startsWith('#!') ? 'shebang' : 'line');
    if (n.name !== 'Script' && n.name !== 'Body') return;
    const node = n.node;
    if (n.name === 'Body' && !['FunctionDefinition', 'ClassDefinition'].includes(node.parent.name)) return;
    let first = node.getChild('Statement');
    if (first?.name === 'StatementGroup') first = first.getChild('Statement');
    if (first?.name === 'ExpressionStatement' && isTextLiteral(first.firstChild, source)) add(first.from, first.to, 'docstring');
  } });
}

export function shell(source, add) {
  const index = createSourceIndex(source);
  walk(parseSh(source, { keepComments: true }), node => {
    if (node.type === 'Comment') add(index(node.start), index(node.end), node.start === 0 && source.startsWith('#!') ? 'shebang' : 'line');
  });
}

export function batch(source, add) {
  let start = 0, quoted = false, continued = false;
  function command(end) {
    const match = /^([\t ]*)(@?rem(?:[\t ]|$)|::)/i.exec(source.slice(start, end));
    if (match && !continued) add(start + match[1].length, end, 'line');
  }
  for (let i = 0; i <= source.length; i++) {
    const c = source[i];
    if (c === '^' && !quoted && i + 1 < source.length) {
      i++;
      if (source[i] === '\r' || source[i] === '\n') {
        if (source[i] === '\r' && source[i + 1] === '\n') i++;
        continued = true;
      }
    } else if (c === '"') quoted = !quoted;
    else if (c === undefined || c === '\r' || c === '\n' || (!quoted && (c === '&' || c === '|'))) {
      command(i);
      if (c === '\r' && source[i + 1] === '\n') i++;
      start = i + 1;
      quoted = false;
      continued = false;
    }
  }
}

export function lineConfig(source, add, pattern) {
  for (const match of source.matchAll(pattern)) {
    const from = match.index + (match[1]?.length || 0);
    add(from, match.index + match[0].length, 'line');
  }
}
