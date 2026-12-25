import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const root = mkdtempSync(path.join(os.tmpdir(), "archinsight-from-code-"));
const cli = path.resolve("build/index.js");

try {
  const scenarios = [
    { id: "open", action: "Reads", branch: "A saved file is requested" },
    { id: "save", action: "Writes", branch: "An editable file is submitted" },
  ];
  for (const scenario of scenarios) writeFlow(scenario, localParticipants);
  assert.deepEqual(run("link").diagnostics, []);

  const drafts = scenarios.map(({ id }) => sequence(id));
  assert(drafts.every(({ participants, steps }) =>
    participants.every(({ kind }) => kind === "local") &&
    steps.every(({ conformance }) => conformance === "local")));

  const model = `context workspace

system editor
    name = Editor

    container server
        component files
            name = Files API
            links:
                -> store

        component store
            name = File store
`;
  write("model.ai", model);
  for (const scenario of scenarios) writeFlow(scenario, importedParticipants);
  assert.deepEqual(run("link").diagnostics, []);

  for (const [index, { id }] of scenarios.entries()) {
    const linked = sequence(id);
    assert.deepEqual(linked.participants.map(({ id, kind }) => [id, kind]), [
      ["workspace/files", "imported"],
      ["workspace/store", "imported"],
    ]);
    assert(linked.steps.every(({ conformance }) => conformance === "matched"));
    assert.deepEqual(trace(linked), trace(drafts[index]), "Promotion must preserve both source traces");
  }
  const supportedEdges = graph().edges;
  assert.deepEqual(supportedEdges.map(endpoints), [["workspace/files", "workspace/store"]]);
  const [supported] = supportedEdges;
  assert.deepEqual(evidence(supported).map(({ id, interactions }) => [id, interactions.length]), [
    ["open", 2], ["save", 2],
  ]);

  write("model.ai", model.replace("            links:\n                -> store\n", ""));
  const gaps = run("link").diagnostics;
  assert.equal(gaps.length, 4, "One missing wire affects two occurrences in each flow");
  assert(gaps.every(({ code, level }) => code === "FLOW_WIRE_MISSING" && level === "WARNING"));
  const [observed, ...others] = graph().edges;
  assert.deepEqual(others, []);
  assert.deepEqual(endpoints(observed), ["workspace/files", "workspace/store"]);
  assert.equal(observed.observedOnly, true, "The drawn flow overlay is not a declared dependency");

  write("model.ai", model + "            links:\n                -> files\n");
  assert.deepEqual(run("link").diagnostics, [], "An unsupported reverse dependency can link cleanly");
  const edges = graph().edges;
  assert.deepEqual(edges.map(endpoints), [
    ["workspace/files", "workspace/store"],
    ["workspace/store", "workspace/files"],
  ]);
  assert.deepEqual(evidence(edges[1]), [], "The CLI supplies empty evidence, not a drift verdict");
} finally {
  rmSync(root, { recursive: true, force: true });
}

function localParticipants() {
  return "component files\n    name = Files API\n\ncomponent store\n    name = File store";
}

function importedParticipants() {
  return "import files from context workspace\nimport store from context workspace";
}

function writeFlow({ id, action, branch }, participants) {
  write(`${id}.ai`, `flow ${id}

${participants()}

condition
    if = ${branch}
        files -> store
            description = ${action} the source
            codeSource = src/files.ts
            codeSymbol = ${id}
            codeCommit = 62d115f
        files <- store
            description = Returns the stored result
`);
}

function trace({ participants, steps, body }) {
  const names = new Map(participants.map(({ id, localId }) => [id, localId]));
  const ordinals = new Map(steps.map(({ id, ordinal }) => [id, ordinal]));
  return {
    steps: steps.map(({ source, target, traversalDirection, authoredOperator, attributes }) =>
      [names.get(source), names.get(target), traversalDirection, authoredOperator, attributes]),
    branches: body[0].branches.map(({ kind, label, body }) =>
      [kind, label, body.map(({ stepId }) => ordinals.get(stepId))]),
  };
}

function sequence(id) {
  return run("render", "--source", `${id}.ai`).diagram;
}

function graph() {
  return run("query", "--source", "model.ai", "--view", "c3");
}

function endpoints({ source, target }) {
  return [source, target];
}

function evidence({ edge }) {
  return run("flow", "list", "--edge", edge.id).flows;
}

function write(name, content) {
  writeFileSync(path.join(root, name), content, "utf8");
}

function run(command, ...args) {
  const subcommands = command === "flow" ? [command, args.shift()] : [command];
  const result = spawnSync(process.execPath, [cli, ...subcommands, root, "--no-cache", "--format", "json", ...args], {
    encoding: "utf8",
  });
  assert.equal(result.status, 0,
    `archinsight ${subcommands.join(" ")} ${args.join(" ")} failed\n${result.stderr}\n${result.stdout}`);
  return JSON.parse(result.stdout);
}
