import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { htmlPayload } from "./html-export-test-payload.mjs";

const root = mkdtempSync(path.join(os.tmpdir(), "archinsight-flow-cli-"));
const cli = path.resolve("build/index.js");

try {
  write("model.ai", `
context shop

system storefront
    name = Storefront

    service api
        name = API
        links:
            -> repository
                call = load

            -> unused
                call = health

    service repository
        name = Repository

    service unused
        name = Unused provider
`);
  write("checkout.ai", `
flow checkout
    name = Checkout
    description = Loads and returns an order

import api from context shop
import repository from context shop

group = Load order
    loop = Retry while the repository is temporarily unavailable
        api -> repository
            technology = HTTP
            codeSource = src/CheckoutService.ts
            codeSymbol = load
            description = Loads the order

    api <- repository
        description = Returns the order
`);
  write("refresh.ai", `
flow refresh
    name = Refresh checkout

import api from context shop
import repository from context shop

api -> repository
    codeSource = src/RefreshService.ts
    codeSymbol = refresh
    description = Refreshes the order
`);
  write("local-flow.ai", `
flow local_ping
    name = Local ping

actor caller
    name = Caller

actor receiver
    name = Receiver

caller -> receiver
    description = Sends a local ping
`);
  write("unmatched.ai", `
flow unmatched
    name = Unmatched interaction

import repository from context shop
import unused from context shop

repository -> unused
    description = Calls an undeclared relationship
`);

  const graph = JSON.parse(success("query", root, "--source", "model.ai", "--view", "c2", "--format", "json").stdout);
  const used = graph.edges.find(({ edge }) => edge.source === "shop/api" && edge.target === "shop/repository");
  const unused = graph.edges.find(({ edge }) => edge.source === "shop/api" && edge.target === "shop/unused");
  assert(used, "the fixture must expose the used logical edge");
  assert(unused, "the fixture must expose the unused logical edge");
  assert.equal(used.flowCount, 2);
  assert.equal(unused.flowCount, 0);
  const observed = graph.edges.find(({ observedOnly }) => observedOnly === true);
  assert.equal(observed?.flowCount, 1);
  assert(graph.edges.every(({ flowRoutes, flowParticipations }) => flowRoutes === undefined && flowParticipations === undefined));
  const outputBudget = Buffer.byteLength(JSON.stringify({ kind: "graph", graph }));
  success("query", root, "-s", "model.ai", "-v", "c2", "--max-output-bytes", String(outputBudget));
  failure("query", root, "-s", "model.ai", "-v", "c2", "--max-output-bytes", String(outputBudget - 1), /AIQ_OUTPUT_TOO_LARGE/);
  const rendered = JSON.parse(successCovered("render", root, "-s", "model.ai", "-v", "c2", "--format", "json").stdout);
  assert.deepEqual(rendered.graph, graph);
  assert.match(rendered.dot, /archinsight-flow-route-/);

  const exact = JSON.parse(successCovered("flow", "list", root, "--edge", used.edge.id, "--format", "json").stdout);
  assert.equal(exact.schemaVersion, "flow-edge-participation.v1");
  assert.equal(exact.edge.kind, "logical");
  assert.deepEqual(exact.flows.map(({ id }) => id), ["checkout", "refresh"]);
  assert.deepEqual(exact.flows[0].interactions.map(({ ordinal, traversalDirection }) => [ordinal, traversalDirection]), [
    [1, "forward"],
    [2, "reverse"],
  ]);
  assert.deepEqual(exact.flows[1].interactions.map(({ ordinal }) => ordinal), [1]);

  const scoped = JSON.parse(successCovered(
    "flow", "list", root, "--edge", used.edge.id,
    "--source", "model.ai", "--view", "c2", "--format", "json",
  ).stdout);
  assert.equal(scoped.edge.kind, "rendered");
  assert.deepEqual(scoped.flows.map(({ id }) => id), ["checkout", "refresh"]);
  assert.equal(scoped.occurrences.length, 1);
  assert.equal(scoped.occurrences[0].source, "shop/api");
  const scopedObserved = JSON.parse(success("flow", "list", root, "--edge", observed.edge.id, "-s", "model.ai", "-v", "c2", "-f", "json").stdout);
  assert.deepEqual(scopedObserved.flows.map(({ id }) => id), ["unmatched"]);

  const empty = JSON.parse(successCovered("flow", "list", root, "--edge", unused.edge.id, "--format", "json").stdout);
  assert.deepEqual(empty.flows, []);
  const exactBatch = JSON.parse(successCovered(
    "flow", "list", root, "--edge", unused.edge.id, "--edge", used.edge.id, "--edge", unused.edge.id, "-f", "json",
  ).stdout);
  assert.equal(exactBatch.schemaVersion, "flow-edge-participation-batch.v1");
  assert.deepEqual(unpackBatch(exactBatch), [empty, exact]);
  failure("flow", "list", root, "--format", "json", /Flow list requires --edge <id>/);
  failure("flow", "list", root, "--edge", "edge-does-not-exist", "--format", "json", /EDGE_NOT_FOUND|not declared/);
  const unknown = failure("flow", "list", root, "--edge", "missing-1", "--edge", used.edge.id, "--edge", "missing-2",
    "-s", "model.ai", "-v", "c1", "-f", "json", /EDGE_NOT_FOUND.*missing-1.*missing-2/);
  assert(unknown.stderr.includes(used.edge.id));
  assert.equal(unknown.stdout, "");
  failure(
    "flow", "list", root, "--edge", used.edge.id,
    "--source", "model.ai", "--view", "c1", "--format", "json",
    /EDGE_OUTSIDE_SCOPE|outside the selected diagram scope/,
  );

  const textList = successCovered("flow", "list", root, "--edge", used.edge.id, "--edge", unused.edge.id, "--format", "text");
  assert.match(textList.stdout, /^edge\t/);
  assert.equal(textList.stdout.match(/^edge\t/gm).length, 2);
  assert.match(textList.stdout, /flow\tcheckout\tCheckout\t1\tforward/);
  assert.match(textList.stdout, /flow\tcheckout\tCheckout\t2\treverse/);

  const svg = successCovered("render", root, "--source", "checkout.ai", "--format", "svg", "--theme", "dark");
  assert.match(svg.stdout, /^<svg/);
  assert.match(svg.stdout, /Checkout/);
  assert.match(svg.stdout, /flow-sequence-frame-group/);
  assert.match(svg.stdout, /flow-sequence-frame-loop/);
  assert.match(svg.stdout, /flow-sequence-step-reply/);
  assert.match(svg.stdout, />1\. HTTP load<\/text>/);
  assert.match(svg.stderr, /RENDER_FINISHED/);

  const lightSvg = success("render", root, "--source", "checkout.ai", "--format", "svg", "--theme", "light");
  assert.match(lightSvg.stdout, /fill="#f4f4f4" stroke="none"/);
  assert.notEqual(lightSvg.stdout, svg.stdout);

  const flowHtml = success("render", root, "--source", "checkout.ai", "--format", "html", "--theme", "dark");
  assert.match(flowHtml.stdout, /^<!doctype html>/);
  const sequencePayload = htmlPayload(flowHtml.stdout);
  assert.equal(sequencePayload.diagram.kind, "flow-sequence");
  assert.equal(sequencePayload.diagram.activeFlowId, "checkout");
  assert.match(sequencePayload.diagram.svg, /flow-sequence-step-reply/);
  assert.match(sequencePayload.diagram.svg, />1\. HTTP load<\/text>/);
  assert.doesNotMatch(flowHtml.stdout, /<(?:script|link)[^>]+src=/i);

  const graphHtml = success("render", root, "--source", "model.ai", "--view", "c2", "--format", "html", "--theme", "dark");
  assert.match(graphHtml.stdout, /^<!doctype html>/);
  const graphPayload = htmlPayload(graphHtml.stdout);
  assert.deepEqual(graphPayload.flows, []);
  assert.deepEqual(graphPayload.model.result.flows.map(({ id }) => id).sort(),
    ["checkout", "local_ping", "refresh", "unmatched"]);
  assert.equal(
    success("render", root, "--source", "model.ai", "--view", "c2", "--format", "html", "--theme", "dark").stdout,
    graphHtml.stdout,
  );

  const unmatchedSvg = success("render", root, "--source", "unmatched.ai", "--format", "svg");
  assert.match(unmatchedSvg.stdout, /flow-sequence-step-missing/);
  assert.match(unmatchedSvg.stderr, /FLOW_WIRE_MISSING/);

  const json = JSON.parse(success("render", root, "--source", "checkout.ai", "--format", "json").stdout);
  assert.equal(json.schemaVersion, "flow-sequence-diagram.v1");
  assert.equal(json.diagram.id, "checkout");
  assert.equal(json.diagram.steps.length, 2);

  const text = success("render", root, "--source", "checkout.ai", "--format", "text");
  assert.match(text.stdout, /^flow\tcheckout\tCheckout\tcheckout\.ai/m);
  assert.match(text.stdout, /step\t2\tshop\/repository\t<-\tshop\/api\tmatched/);

  const png = path.join(root, "checkout.png");
  success("render", root, "--source", "checkout.ai", "--format", "png", "--out", png);
  const pngBytes = readFileSync(png);
  assert.deepEqual([...pngBytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  const svgWidth = Number(/<svg\b[^>]*\bwidth="([^"]+)"/.exec(svg.stdout)?.[1]);
  assert(Math.abs(pngBytes.readUInt32BE(16) - Math.ceil(svgWidth * 200 / 96)) <= 1);

  const single = success("render", path.join(root, "local-flow.ai"), "--format", "svg");
  assert.match(single.stdout, /Local ping/);
  assert.match(single.stdout, /Sends a local ping/);

  failure("render", root, "--source", "checkout.ai", "--format", "dot", /DOT output is not supported.*html/);
  failure(
    "render", root, "--source", "checkout.ai", "--view", "c2", "--format", "svg",
    /Flow sources do not accept graph scope options: --view/,
  );

  const exampleProject = path.resolve("../examples/archinsight");
  const boundFlow = success(
    "render", exampleProject, "--source", "flows/open-project.ai",
    "--format", "svg", "--theme", "dark", "--no-cache",
  );
  assert.match(boundFlow.stdout, /flow-sequence-participant-icon/);
  assert.match(boundFlow.stdout, /flow-sequence-participant-deployment-use/);
  const examplePng = path.join(root, "open-project.png");
  success("render", exampleProject, "--source", "flows/open-project.ai", "--format", "png", "--no-cache", "--out", examplePng);
  const examplePngBytes = readFileSync(examplePng);
  assert.deepEqual([...examplePngBytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  const exampleWidth = examplePngBytes.readUInt32BE(16);
  const exampleHeight = examplePngBytes.readUInt32BE(20);
  const exampleSvgSize = /^<svg\b[^>]*\bwidth="([^"]+)"[^>]*\bheight="([^"]+)"/.exec(boundFlow.stdout);
  assert(exampleSvgSize);
  assert.equal(exampleWidth, Math.ceil(Number(exampleSvgSize[1]) * 200 / 96));
  assert.equal(exampleHeight, Math.ceil(Number(exampleSvgSize[2]) * 200 / 96));
  const d2Graph = JSON.parse(success(
    "query", exampleProject,
    "--source", "components/frontend_components.ai",
    "--view", "deployment-container",
    "--environment", "sa",
    "--format", "json", "--no-cache",
  ).stdout);
  const d2Scope = ["-s", "components/frontend_components.ai", "-v", "deployment-container", "-e", "sa", "-f", "json", "--no-cache"];
  const d2Batch = JSON.parse(successCovered("flow", "list", exampleProject,
    ...d2Graph.edges.flatMap(({ edge }) => ["--edge", edge.id]), ...d2Scope).stdout);
  const d2Reports = new Map(unpackBatch(d2Batch).map((report) => [report.edge.id, report]));
  for (const { edge, flowCount } of d2Graph.edges) assert.equal(flowCount, d2Reports.get(edge.id)?.flows.length);
  assert(d2Batch.edges.reduce((sum, { flows }) => sum + flows.length, 0) > d2Batch.flows.length);
  const d2Edge = [...d2Reports.values()].find(({ flows }) => flows.some(({ interactions }) =>
    interactions.some(({ physicalOrder, physicalTraversalDirection }) => physicalOrder !== undefined && physicalTraversalDirection === "reverse")
  ))?.edge;
  assert(d2Edge, "the deployment fixture must expose a reverse physical flow hop");
  const exactDeployment = JSON.parse(successCovered(
    "flow", "list", exampleProject, "--edge", d2Edge.id, "--format", "json", "--no-cache",
  ).stdout);
  assert.equal(exactDeployment.edge.kind, "deployment");
  assert(exactDeployment.flows.some(({ interactions }) => interactions.some((interaction) =>
    interaction.environment === "sa"
      && interaction.physicalOrder !== undefined
      && interaction.physicalTraversalDirection === "reverse"
  )));
  const scopedDeployment = JSON.parse(successCovered(
    "flow", "list", exampleProject, "--edge", d2Edge.id, ...d2Scope,
  ).stdout);
  assert.deepEqual(scopedDeployment, d2Reports.get(d2Edge.id));
  assert.equal(scopedDeployment.edge.kind, "deployment");
  assert(scopedDeployment.occurrences.some(({ environments }) => environments.includes("sa")));
  assert.deepEqual(scopedDeployment.flows.map(({ id }) => id), exactDeployment.flows.map(({ id }) => id));
  const unusedDeploymentEdge = d2Graph.edges.find(({ edge, flowCount }) =>
    edge.projected === true && flowCount === 0
  );
  assert(unusedDeploymentEdge, "the deployment fixture must expose a known edge without flow participation");
  const emptyDeployment = JSON.parse(successCovered(
    "flow", "list", exampleProject, "--edge", unusedDeploymentEdge.edge.id,
    "--format", "json", "--no-cache",
  ).stdout);
  assert.equal(emptyDeployment.edge.kind, "deployment");
  assert.deepEqual(emptyDeployment.flows, []);

  const d1Graph = JSON.parse(success(
    "query", exampleProject,
    "--source", "components/frontend_components.ai",
    "--view", "deployment-system",
    "--format", "json", "--no-cache",
  ).stdout);
  const d1Edge = d1Graph.edges.find(({ flowCount }) => flowCount > 0);
  assert(d1Edge, "the deployment fixture must expose a D1 edge with flow participation");
  const scopedD1 = JSON.parse(success(
    "flow", "list", exampleProject,
    "--edge", d1Edge.edge.id,
    "--source", "components/frontend_components.ai",
    "--view", "deployment-system",
    "--format", "json", "--no-cache",
  ).stdout);
  assert.equal(scopedD1.flows.length, d1Edge.flowCount);

  console.log("CLI flow rendering and edge participation contracts passed");
} finally {
  rmSync(root, { recursive: true, force: true });
}

function unpackBatch(batch) {
  const flowDetails = new Map(batch.flows.map((flow) => [flow.id, flow]));
  return batch.edges.map(({ flows, ...edge }) => ({
    schemaVersion: "flow-edge-participation.v1",
    ...edge,
    flows: flows.map(({ flowId, interactions }) => ({ ...flowDetails.get(flowId), interactions })),
  }));
}

function write(name, content) {
  const file = path.join(root, name);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content.trimStart());
}

function run(instrumentCoverage, ...args) {
  const env = instrumentCoverage ? process.env : { ...process.env };
  if (!instrumentCoverage) delete env.NODE_V8_COVERAGE;
  return spawnSync(process.execPath, [cli, ...args], {
    cwd: path.resolve(".."), encoding: "utf8", env, maxBuffer: 16 * 1024 * 1024,
  });
}

function success(...args) {
  const result = run(false, ...args);
  assert.equal(result.status, 0, `stdout:\n${result.stdout}\nstderr:\n${result.stderr}`);
  return result;
}

function successCovered(...args) {
  const result = run(true, ...args);
  assert.equal(result.status, 0, `stdout:\n${result.stdout}\nstderr:\n${result.stderr}`);
  return result;
}

function failure(...args) {
  const expected = args.pop();
  const result = run(false, ...args);
  assert.equal(result.status, 1, `stdout:\n${result.stdout}\nstderr:\n${result.stderr}`);
  assert.match(result.stderr, expected);
  return result;
}
