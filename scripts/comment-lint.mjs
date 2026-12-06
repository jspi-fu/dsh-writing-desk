import { parseArgs } from 'node:util';
import { additions, inventory, renames, rootDirectory } from './comment-lint/git.mjs';

const usage = `Usage: npm run lint:comments [-- --base <git-ref-or-tree>]
       node scripts/comment-lint.mjs --inventory [--ref <git-ref-or-tree>]
Default: compare HEAD with the working tree, including nonignored untracked sources.
For committed PRs, pass the merge-base; for pushes, pass the pre-push tree.
Inventory writes JSON to stdout. Offsets are UTF-16 [from,to), lines and columns are 1-based.`;

function main() {
  const { values } = parseArgs({ options: { base: { type: 'string' }, ref: { type: 'string' }, inventory: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } } });
  if (values.help) return console.log(usage);
  if ((values.ref !== undefined && !values.inventory) || (values.base !== undefined && values.inventory) || values.ref === '' || values.base === '') throw new Error(usage);
  const cwd = rootDirectory();
  if (values.inventory) return process.stdout.write(JSON.stringify(inventory(cwd, values.ref)) + '\n');
  const before = inventory(cwd, values.base ?? 'HEAD'), after = inventory(cwd);
  const extra = additions(before, after, renames(cwd, values.base ?? 'HEAD'));
  for (const c of extra) console.error(`${c.path}:${c.line}:${c.column}: new or changed ${c.kind}: ${c.text.split(/[\r\n]/)[0].slice(0, 100)}`);
  console.log(`Compared with ${before.ref} (${before.tree}): ${before.totals.comments} -> ${after.totals.comments} comments; ${before.totals.commentOnlyLines} -> ${after.totals.commentOnlyLines} comment-only lines; ${extra.length} new or changed.`);
  if (extra.length) process.exitCode = 1;
}
try { main(); } catch (error) { console.error(error.message); process.exitCode = 2; }
