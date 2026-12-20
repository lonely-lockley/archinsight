import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve('src/skill/resources');
const reference = readFileSync(path.join(root, 'shared/references/flows.md'), 'utf8');
assert.match(reference, /archinsight flow roots \. --format json/);
assert.match(reference, /one untraced root at a time/i);
assert.match(reference, /never invent/i);
assert.match(reference, /never rewrite the curated model automatically/i);
assert.match(reference, /codeSource/);
assert.match(reference, /codeSymbol/);
assert.match(reference, /codeCommit/);
assert.match(reference, /structural exposure,\s*not a guaranteed outage/i);

for (const entrypoint of ['targets/codex/SKILL.md', 'targets/claude/SKILL.md', 'targets/generic/archinsight.md']) {
  const source = readFileSync(path.join(root, entrypoint), 'utf8');
  assert.match(source, /references\/flows\.md/, `${entrypoint} must route flow generation to the focused reference`);
}

console.log('generated flow skill contracts passed');
