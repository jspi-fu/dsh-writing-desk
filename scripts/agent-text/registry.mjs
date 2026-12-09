import { run as adrFormat } from './checks/adr-format.mjs';
import { run as budget } from './checks/budget.mjs';
import { run as designFrontmatter } from './checks/design-frontmatter.mjs';
import { run as designTokenRefs } from './checks/design-token-refs.mjs';
import { run as icons } from './checks/icons.mjs';
import { run as links } from './checks/links.mjs';
import { run as manifestCoverage } from './checks/manifest-coverage.mjs';
import { run as pointers } from './checks/pointers.mjs';
import { run as privateColors } from './checks/private-colors.mjs';
import { run as productBoundaries } from './checks/product-boundaries.mjs';
import { run as skillFrontmatter } from './checks/skill-frontmatter.mjs';
import { run as uiOverflow } from './checks/ui-overflow.mjs';

export const checks = [
  { id: 'links', title: '相对链接与反引号仓库路径必须存在', run: links },
  { id: 'budget', title: 'agent-facing 文件不超过字节预算', run: budget },
  { id: 'pointers', title: 'AGENTS.md 点名的文件与脚本必须存在', run: pointers },
  { id: 'skill-frontmatter', title: 'SKILL.md frontmatter 与围栏格式', run: skillFrontmatter },
  { id: 'adr-format', title: 'ADR 文件名、编号、结构与内部链接', run: adrFormat },
  { id: 'design-frontmatter', title: 'DESIGN.md frontmatter 只允许 name 与 description', run: designFrontmatter },
  { id: 'icons', title: '不得手搓图标 path，图标只来自 lucide', run: icons },
  { id: 'product-boundaries', title: '插件宿主侧不做模型调用且宿主版本范围与 PRODUCT.md 一致', run: productBoundaries },
  { id: 'manifest-coverage', title: 'audit/manifest.json 覆盖全部 agent-facing 文件', run: manifestCoverage },
  { id: 'ui-overflow', title: '≤3 个动作不得折进溢出菜单', run: uiOverflow },
  { id: 'design-token-refs', title: 'DESIGN.md 引用的非宿主令牌必须在 client CSS 里定义', run: designTokenRefs },
  { id: 'private-colors', title: 'client CSS 不得引入未登记的品牌色', run: privateColors }
];

export const checkIds = checks.map((check) => check.id);
