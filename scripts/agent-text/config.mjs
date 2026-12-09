import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

function readConfig(name) {
  return JSON.parse(readFileSync(join(here, name), 'utf8'));
}

export const budgets = readConfig('budgets.json');
export const allowlist = readConfig('allowlist.json');
