import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve('src/skill/resources');
const reference = readFileSync(path.join(root, 'shared/references/flows.md'), 'utf8');
const authoring = readFileSync(path.join(root, 'shared/references/flow-authoring.md'), 'utf8');

assert.match(authoring, /ordered behavioral scenario over the logical architecture/i);
assert.match(authoring, /one contiguous import block/i);
assert.match(authoring, /api <- repository/);
assert.match(authoring, /codeSource/);
assert.match(authoring, /codeSymbol/);
assert.match(authoring, /manual step ids or ordinals/i);
assert.match(authoring, /elseIf/);
assert.match(authoring, /bind storage from backend as project_database/);
assert.match(authoring, /FLOW_WIRE_MISSING/);
assert.match(authoring, /does not\s+authorize adding, removing, or rewriting logical relationships/i);
assert.match(authoring, /Counterexample: implementation metadata in the flow header/);
assert.match(authoring, /Do not wrap the entire flow or an entire condition branch/i);
assert.match(authoring, /Do not replace an explicit transition with metadata such as `referencedBy`/i);
assert.match(reference, /archinsight flow roots \. --format json/);
assert(reference.includes('Treat `0/0` as no roots detected by this scan'));
assert.match(reference, /Resolve interface implementations, dispatch, feature flags, targets/);
assert.match(reference, /For a flow-only change, preserve the existing model/);
assert.match(reference, /codeSource/);
assert.match(reference, /codeSymbol/);
assert.match(reference, /codeCommit/);
assert.match(reference, /structural exposure and does not predict an outage/i);
assert.match(authoring, /archinsight render \. --source flows\/<flow-source>\.ai --format svg/);

const cli = readFileSync(path.join(root, 'shared/references/cli.md'), 'utf8');
const analysis = readFileSync(path.join(root, 'shared/references/analysis.md'), 'utf8');
assert.match(cli, /archinsight flow list .*--edge edge-id/);
assert.match(cli, /flow-sequence-diagram\.v1/);
assert.match(cli, /flow-edge-participation\.v1/);
assert.match(cli, /do not accept DOT/i);
assert.match(analysis, /Flows Using a Relationship/);
assert.match(analysis, /archinsight flow list \. --edge/);
assert.match(analysis, /Never derive this answer by grepping flow sources/i);

for (const entrypoint of ['targets/codex/SKILL.md', 'targets/claude/SKILL.md', 'targets/generic/archinsight.md']) {
  const source = readFileSync(path.join(root, entrypoint), 'utf8');
  assert.match(source, /references\/flow-authoring\.md/, `${entrypoint} must route flow authoring to the focused reference`);
  assert.match(source, /references\/flows\.md/, `${entrypoint} must route flow generation to the focused reference`);
  assert.match(source, /archinsight flow list --edge/, `${entrypoint} must route edge scenario analysis to the CLI index`);
}

console.log('generated flow skill contracts passed');
