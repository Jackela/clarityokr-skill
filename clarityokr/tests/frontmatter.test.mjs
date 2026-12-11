import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const skillRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const raw = readFileSync(path.join(skillRoot, 'SKILL.md'), 'utf8');

function frontmatter() {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
  assert.ok(match, 'SKILL.md has frontmatter');
  return match[1];
}

function field(block, name) {
  const match = block.match(new RegExp(`^${name}:\\s*(.*)$`, 'm'));
  assert.ok(match, `${name} is present`);
  return match[1].trim();
}

test('name matches the skill directory and the Agent Skills pattern', () => {
  const block = frontmatter();
  const name = field(block, 'name');
  assert.match(name, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  assert.ok(name.length >= 1 && name.length <= 64);
  assert.equal(path.basename(skillRoot), name);
  assert.equal(name, 'clarityokr');
});

test('description says what the skill does and when to use it', () => {
  const description = field(frontmatter(), 'description');
  const text = description.startsWith('"') ? description.slice(1, -1) : description;
  assert.equal(text.length >= 1 && text.length <= 1024, true);
  for (const term of ['模糊意图', 'Objective', 'Key Results', '起草', '关键结果', '复盘', '重生成', '导出', '含糊目标']) {
    assert.ok(text.includes(term), `description includes ${term}`);
  }
});
