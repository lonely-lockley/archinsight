import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildLanguageSnapshotResultFromSources,
  coreLanguageSnapshot,
  flowSequenceDiagram,
  flowSequenceDiagrams,
  flowInfrastructureImpactMetadata,
  flowIndex,
  linkProject,
  projectFlowsOntoRenderGraph,
  ProjectLinkerState,
  renderGraphviz,
  renderedEdgeFlowParticipations,
  selectGraph,
} from "../build/runtime/index.js";
import { flowImpactClassToken, flowIdsForEdge, flowRouteClassToken, hasEdgeFlows, orderFlowPlayback }
  from "../build/runtime/flow-render-identity.js";
import { flowInfrastructureImpactsFromClasses } from "../build/runtime/flow-infrastructure-impact.js";

const reportingFlowSource = `
flow reporting

import api from context application
import reporter from context application

api -> reporter
    call = report
`;

const sources = [
  source("definitions.ai", `
define type AppEnvironment of Environment
    Compute compute
    Storage cache
    InfrastructureComponent unrelated
`),
  environment("eu"),
  environment("us"),
  source("application.ai", `
context application

deploymentProfile regional
    appliesTo:
        production from eu
        production from us
    runsOn compute

system platform
    name = Platform

    service api
        name = API
        deployment:
            uses regional
            uses cache as project_database
        component api_controller
            name = API controller
        links:
            -> worker
                call = process
                deployment:
                    route cacheRoute
            -> reporter
                call = report
                deployment:
                    route cacheRoute
            -> orphan
                call = orphaned

    service worker
        name = Worker
        deployment:
            uses regional
        component worker_handler
            name = Worker handler

    service reporter
        name = Reporter
        deployment:
            uses regional

    service orphan
        name = Orphan
        deployment:
            uses regional
`),
  source("checkout-flow.ai", `
flow checkout

import api from context application
import worker from context application
import orphan from context application
import api_controller from context application
import worker_handler from context application

api -> worker
    call = process
api <- worker
    call = process
api -> orphan
    call = orphaned
api_controller <- worker_handler
    call = process
`),
  source("reporting-flow.ai", reportingFlowSource),
  source("persistence-flow.ai", `
flow persistence

import api_controller from context application
import api from context application

bind cache from api as project_database

api_controller -> project_database
    description = Persists the source
api_controller <- project_database
    description = Confirms the write
`),
];

const snapshot = buildLanguageSnapshotResultFromSources(sources, [coreLanguageSnapshot]);
assertNoErrors(snapshot.diagnostics);
const result = linkProject({ snapshot: snapshot.snapshot, sources });
assertNoErrors(result.diagnostics);
const indexes = flowIndex(result);
for (const field of ["flowParticipationsByEdge", "flowDeploymentEdges", "flowParticipationsByDeploymentEdge",
  "flowExposuresByInfrastructure", "flowRealizationsByFlow"]) {
  assert.equal(Object.hasOwn(result, field), false, "linked snapshots must contain only canonical flow data");
}
const deploymentContainerQuery = readFileSync(
  new URL("../../../src/main/resources/com/github/lonelylockley/insight/builtin-views/deployment-container.aiq", import.meta.url),
  "utf8",
);

const checkout = result.flows.find(({ id }) => id === "checkout");
const reporting = result.flows.find(({ id }) => id === "reporting");
const persistence = result.flows.find(({ id }) => id === "persistence");
assert(checkout);
assert(reporting);
assert(persistence);
assert(flowSequenceDiagram(result, "persistence")?.participants.some(({ localId, kind }) =>
  localId === "project_database" && kind === "deployment-use"
));
assert.equal(persistence.participants.find(({ localId }) => localId === "project_database")?.kind, "deployment-use");
assert.deepEqual(persistence.interactions.map(({ conformance }) => conformance), ["deployment", "deployment"]);
assert(persistence.interactions.every(({ id }) =>
  !result.edges.some((edge) => indexes.logicalSteps(edge.id).some(({ interaction }) => interaction.id === id))
), "bound deployment uses must not create or participate in logical C edges");
for (const [index, interaction] of persistence.interactions.entries()) {
  const physical = indexes.deploymentParticipations({ flow: persistence, interaction });
  assert.deepEqual(new Set(physical.map(({ environment }) => environment)), new Set(["eu", "us"]));
  assert(physical.every(({ logicalEdgeId }) => logicalEdgeId === undefined));
  assert.deepEqual(new Set(physical.map(({ physicalTraversalDirection }) => physicalTraversalDirection)),
    new Set([index === 0 ? "forward" : "reverse"]));
}
for (const environmentId of ["eu", "us"]) {
  assert(indexes.infrastructureExposures(`${environmentId}/redis`).some(({ flowId, kind }) =>
    flowId === "persistence" && kind === "use"
  ));
}
const impactMetadata = flowInfrastructureImpactMetadata(result);
assert.deepEqual(impactMetadata["eu/redis"].map(({ flowId, environment, kinds }) => [flowId, environment, kinds]), [
  ["checkout", "eu", ["route", "use"]],
  ["persistence", "eu", ["use"]],
  ["reporting", "eu", ["route", "use"]],
]);

const checkoutMapped = checkout.interactions[0];
const checkoutResponse = checkout.interactions[1];
const checkoutUnmapped = checkout.interactions[2];
const checkoutReverseComponent = checkout.interactions[3];
const reportingMapped = reporting.interactions[0];
assert(checkoutMapped);
assert(checkoutResponse);
assert(checkoutUnmapped);
assert(checkoutReverseComponent);
assert(reportingMapped);

for (const [flow, interaction] of [[checkout, checkoutMapped], [checkout, checkoutResponse], [reporting, reportingMapped]]) {
  const physical = indexes.deploymentParticipations({ flow, interaction });
  assert(physical.length > 0, "a routed flow step must index its physical deployment edges");
  assert.deepEqual(new Set(physical.map(({ environment }) => environment)), new Set(["eu", "us"]));
  assert(physical.every(({ logicalEdgeId }) => interaction.matchedEdgeIds.includes(logicalEdgeId)));
}

const euGraph = selectGraph(
  result,
  { context: "application", tab: "application.ai", view: "deployment-container", environment: "eu" },
  deploymentContainerQuery,
);
for (const view of ["deployment-container", "deployment"]) {
  const query = readFileSync(
    new URL(`../../../src/main/resources/com/github/lonelylockley/insight/builtin-views/${view}.aiq`, import.meta.url),
    "utf8",
  );
  const graph = selectGraph(result, { context: "application", tab: "application.ai", view, environment: "eu" }, query);
  const persistenceEdges = graph.edges.filter(({ flowParticipations }) =>
    flowParticipations?.some(({ flowId }) => flowId === "persistence") === true
  );
  assert.equal(persistenceEdges.length, view === "deployment" ? 2 : 1,
    `${view} must materialize one flow-only deployment-use hop per visible environment`);
  for (const edge of persistenceEdges) {
    assert(edge.target.includes("/redis"));
    assert.deepEqual(new Set(edge.flowParticipations
      .filter(({ flowId }) => flowId === "persistence")
      .map(({ traversalDirection }) => traversalDirection)), new Set(["forward", "reverse"]));
  }
}
assert(euGraph.edges.some(({ edge, flowParticipations }) =>
  indexes.deploymentSteps(edge.id).length > 0
    && flowParticipations?.some(({ flowId }) => flowId === "checkout") === true
), "deployment diagrams must carry flow participation metadata on physical edges");
const euCheckoutRealization = indexes.realizations("checkout").find(({ interactionId, environment }) =>
  interactionId === checkoutMapped.id && environment === "eu"
);
assert(euCheckoutRealization);
assert.deepEqual(euCheckoutRealization.deploymentEdgeIds.map((id) => {
  const edge = result.edges.find((candidate) => candidate.id === id);
  return [edge?.source, edge?.target];
}), [
  ["eu/redis", "application/api"],
  ["application/worker", "eu/redis"],
], "deployment realization edges must follow flow traversal rather than linked-edge or hash order");
assert.deepEqual(euCheckoutRealization.deploymentEdgeIds.map((id) => {
  const participation = indexes.participationsOnDeploymentEdge(id).find(({ interactionId, environment }) =>
    interactionId === checkoutMapped.id && environment === "eu"
  );
  return [
    participation?.physicalOrder,
    participation?.physicalTraversalDirection,
    participation?.physicalContinuousFromPrevious,
  ];
}), [
  [1, "reverse", false],
  [2, "reverse", true],
]);
const euReverseComponentRealization = indexes.realizations("checkout").find(({ interactionId, environment }) =>
  interactionId === checkoutReverseComponent.id && environment === "eu"
);
assert(euReverseComponentRealization);
assert.deepEqual(euReverseComponentRealization.deploymentEdgeIds.map((id) => {
  const edge = result.edges.find((candidate) => candidate.id === id);
  const participation = indexes.participationsOnDeploymentEdge(id).find(({ interactionId, environment }) =>
    interactionId === checkoutReverseComponent.id && environment === "eu"
  );
  return [edge?.source, edge?.target, participation?.physicalTraversalDirection];
}), [
  ["application/worker", "eu/redis", "forward"],
  ["eu/redis", "application/api", "forward"],
], "component-level reverse flows must start from the physical ancestor present in the D2 route");
assert.deepEqual(euGraph.edges.flatMap((edge) => (edge.flowParticipations ?? [])
  .filter(({ flowId, interactionId }) => flowId === "checkout" && interactionId === checkoutMapped.id)
  .map((participation) => ({ edge, participation })))
  .sort((left, right) => left.participation.playbackOrder - right.participation.playbackOrder)
  .map(({ edge, participation }) => [
    edge.source,
    edge.target,
    participation.traversalDirection,
    participation.playbackOrder,
    participation.playbackContinuousFromPrevious,
  ]), [
  ["eu/redis", "application/api@@eu/compute", "reverse", 1, false],
  ["application/worker@@eu/compute", "eu/redis", "reverse", 2, true],
], "D2 rendering must preserve indexed physical route order and direction");
assert.deepEqual(euGraph.edges.flatMap((edge) => (edge.flowParticipations ?? [])
  .filter(({ flowId, interactionId }) => flowId === "checkout" && interactionId === checkoutResponse.id)
  .map((participation) => ({ edge, participation })))
  .sort((left, right) => left.participation.playbackOrder - right.participation.playbackOrder)
  .map(({ edge, participation }) => [
    edge.source,
    edge.target,
    participation.traversalDirection,
    participation.playbackOrder,
    participation.playbackContinuousFromPrevious,
  ]), [
  ["application/worker@@eu/compute", "eu/redis", "forward", 3, true],
  ["eu/redis", "application/api@@eu/compute", "forward", 4, true],
], "D2 response playback must traverse the projected route back to the caller");
const euScope = { context: "application", tab: "application.ai", view: "deployment-container", environment: "eu" };
const compact = selectGraph(result, euScope, deploymentContainerQuery, { flowProjection: "routes" });
assert.deepEqual(compact.edges.map(({ source, target, edge }) => [source, target, edge.id]),
  euGraph.edges.map(({ source, target, edge }) => [source, target, edge.id]));
assert(compact.edges.every(({ flowParticipations }) => flowParticipations === undefined));
const sequences = flowSequenceDiagrams(result);
const participationSignature = ({ flowId, ordinal, environment, traversalDirection, physicalOrder }) =>
  JSON.stringify([flowId, ordinal, environment, traversalDirection, physicalOrder]);
for (const [edgeIndex, edge] of compact.edges.entries()) {
  const expected = euGraph.edges[edgeIndex].flowParticipations ?? [];
  const actual = renderedEdgeFlowParticipations(result, edge);
  assert.deepEqual(actual.map(participationSignature).sort(), expected.map(participationSignature).sort());
  const classes = ["edge", ...(edge.flowRoutes ?? []).map((route) => flowRouteClassToken(route, edgeIndex))];
  assert.equal(hasEdgeFlows(classes), expected.length > 0);
  assert.deepEqual(flowIdsForEdge(classes, sequences).sort(), [...new Set(expected.map(({ flowId }) => flowId))].sort());
}
for (const flow of [checkout, persistence]) {
  const steps = flowSequenceDiagram(result, flow.id).steps;
  const actual = orderFlowPlayback(compact.edges.flatMap(({ source, target, flowRoutes }, edgeIndex) =>
    (flowRoutes ?? []).flatMap((route) => steps.filter(({ routeId }) => routeId === route.routeId)
      .map(({ ordinal }) => ({ ...route, ordinal, edgeIndex, source, target })))));
  const expected = euGraph.edges.flatMap(({ source, target, flowParticipations }) =>
    (flowParticipations ?? []).filter(({ flowId }) => flowId === flow.id)
      .map((participation) => ({ ...participation, source, target })));
  const signature = (items) => items.map((item) => JSON.stringify([
    item.ordinal, item.source, item.target, item.environment, item.traversalDirection,
    item.playbackOrder, item.playbackContinuousFromPrevious,
  ])).sort();
  assert.deepEqual(signature(actual), signature(expected), flow.id);
}
assert.deepEqual(
  flowInfrastructureImpactsFromClasses("eu/redis",
    indexes.infrastructureRoutes("eu/redis").map(flowImpactClassToken), flowSequenceDiagrams(result)),
  impactMetadata["eu/redis"],
);
const repeated = linkProject({ snapshot: snapshot.snapshot, sources: [
  ...sources,
  ...Array.from({ length: 40 }, (_, index) =>
    source(`reporting-copy-${index}.ai`, reportingFlowSource.replace("flow reporting", `flow reporting_${index}`))),
] });
assertNoErrors(repeated.diagnostics);
const { flows: baseFlows, imports: baseImports, graph: baseGraph, ...baseModel } = result;
const { flows: repeatedFlows, imports: repeatedImports, graph: repeatedIndexedGraph, ...repeatedModel } = repeated;
assert.equal(repeatedFlows.length - baseFlows.length, 40);
assert.equal(repeatedImports.length - baseImports.length, 80);
for (const key of Object.keys(baseModel)) assert.equal(
  JSON.stringify(repeatedModel[key]).length, JSON.stringify(baseModel[key]).length,
  `repeated flows must not grow the serialized ${key}`,
);
assert.equal(repeatedIndexedGraph.nodes().filter(({ kind }) => kind !== "source").length,
  baseGraph.nodes().filter(({ kind }) => kind !== "source").length);
assert.equal(repeatedIndexedGraph.relations().filter(({ kind }) => kind === "REFERENCES").length,
  baseGraph.relations().filter(({ kind }) => kind === "REFERENCES").length);
const repeatedGraph = selectGraph(repeated, euScope, deploymentContainerQuery, { flowProjection: "routes" });
assert(renderGraphviz(repeated, repeatedGraph) === renderGraphviz(result, compact),
  "repeating a route must not add another SVG route or impact marker");

const allEnvironmentPhysicalGraph = projectFlowsOntoRenderGraph(result, {
  context: "application",
  elements: Object.fromEntries(result.elements.map((element) => [element.id, element])),
  edges: result.edges
    .filter((edge) => indexes.deploymentSteps(edge.id).some(({ flow }) => flow.id === "checkout"))
    .map((edge) => ({ edge, source: edge.source, target: edge.target, derived: true, projected: true })),
  groups: [],
  externalElements: [],
});
const phasesByEnvironmentAndHop = allEnvironmentPhysicalGraph.edges.flatMap((edge) =>
  (edge.flowParticipations ?? []).filter(({ flowId, interactionId }) =>
    flowId === "checkout" && interactionId === checkoutMapped.id
  )
).map(({ environment, physicalOrder, playbackOrder }) => [environment, physicalOrder, playbackOrder]);
assert.deepEqual(phasesByEnvironmentAndHop.sort(), [
  ["eu", 1, 1],
  ["eu", 2, 2],
  ["us", 1, 1],
  ["us", 2, 2],
].sort(), "the same physical hop in independent environments must share one playback phase");
assert(renderGraphviz(result, euGraph).includes("archinsight-flow-impact"),
  "affected infrastructure nodes must remain discoverable in rendered SVG");

for (const environmentId of ["eu", "us"]) {
  const redisId = `${environmentId}/redis`;
  const redisExposures = indexes.infrastructureExposures(redisId);
  assert.deepEqual(
    new Set(redisExposures.filter(({ kind }) => kind === "route").map(({ flowId }) => flowId)),
    new Set(["checkout", "reporting"]),
    `${redisId} failure impact must include every routed flow`,
  );
  assert(redisExposures.every(({ evidencePath }) => evidencePath.includes(redisId)));

  const unrelatedId = `${environmentId}/unrelated`;
  assert.deepEqual(indexes.infrastructureExposures(unrelatedId), [],
    "unrelated infrastructure must not be reported as flow impact");
}

assert.deepEqual(
  indexes.realizations("checkout")
    .filter(({ interactionId }) => interactionId === checkoutMapped.id)
    .map(({ environment, status }) => [environment, status]),
  [["eu", "mapped"], ["us", "mapped"]],
);
assert.deepEqual(
  indexes.realizations("checkout")
    .filter(({ interactionId }) => interactionId === checkoutUnmapped.id)
    .map(({ environment, status, reason }) => [environment, status, reason]),
  [
    ["eu", "unmapped", "missing-deployment-projection"],
    ["us", "unmapped", "missing-deployment-projection"],
  ],
  "a missing deployment route must stay explicitly unmapped in every affected environment",
);

const routedOrigins = result.edges
  .filter(({ projected, projectionOrigins }) => projected === true && (projectionOrigins?.length ?? 0) > 0)
  .flatMap(({ projectionOrigins }) => projectionOrigins ?? []);
assert(routedOrigins.some(({ logicalEdgeId }) => logicalEdgeId === checkoutMapped.matchedEdgeIds[0]));
assert(routedOrigins.some(({ logicalEdgeId }) => logicalEdgeId === reportingMapped.matchedEdgeIds[0]));

const state = new ProjectLinkerState({ snapshot: snapshot.snapshot, sources }, result);
const incrementallyUpdated = state.replaceSource({
  sourceName: "reporting-flow.ai",
  source: reportingFlowSource.replace("call = report", "call = unknown"),
}).result;
for (const environmentId of ["eu", "us"]) {
  assert.equal(
    flowIndex(incrementallyUpdated).infrastructureExposures(`${environmentId}/redis`)
      .some(({ flowId, kind }) => flowId === "reporting" && kind === "route"),
    false,
    "incremental flow relinking must remove stale routed infrastructure impact",
  );
}
assert(flowIndex(incrementallyUpdated).realizations("reporting").every(({ status, reason }) =>
  status === "unmapped" && reason === "missing-wire"
));

const bindingState = new ProjectLinkerState({ snapshot: snapshot.snapshot, sources }, result);
const stablePersistence = bindingState.result().flows.find(({ id }) => id === "persistence");
const removedUse = bindingState.replaceSource({
  sourceName: "application.ai",
  source: sources.find(({ sourceName }) => sourceName === "application.ai").source
    .replace("            uses cache as project_database\n", ""),
});
assert.strictEqual(removedUse.result.flows.find(({ id }) => id === "persistence"), stablePersistence,
  "deployment use edits must not reparse or relink an unchanged flow");
assert.equal(removedUse.relinkedSources.has("persistence-flow.ai"), false);
assert(removedUse.result.diagnostics.some(({ code, sourceName }) =>
  code === "FLOW_BINDING_MISSING" && sourceName === "persistence-flow.ai"
));
assert(stablePersistence.interactions.every((interaction) =>
  flowIndex(removedUse.result).deploymentParticipations({ flow: stablePersistence, interaction }).length === 0));

const replaceSource = (inputs, sourceName, transform) => inputs.map((item) =>
  item.sourceName === sourceName ? { ...item, source: transform(item.source) } : item
);
const missingBinding = linkProject({
  snapshot: snapshot.snapshot,
  sources: replaceSource(sources, "persistence-flow.ai", (text) => text.replace("bind cache", "bind missing")),
});
assert.deepEqual(missingBinding.diagnostics.filter(({ code }) => code === "FLOW_BINDING_MISSING").map(({ sourceName, line }) =>
  [sourceName, line]), [["persistence-flow.ai", 6]]);

const missingOwner = linkProject({
  snapshot: snapshot.snapshot,
  sources: replaceSource(sources, "persistence-flow.ai", (text) => text.replace("import api from context application\n", "")),
});
assert(missingOwner.diagnostics.some(({ code, line }) => code === "FLOW_BIND_OWNER_NOT_IMPORTED" && line === 5));

const ambiguousSources = sources.map((item) => item.sourceName === "definitions.ai"
  ? { ...item, source: item.source.replace("Storage cache", "List of Storage cache") }
  : item.sourceName === "eu.ai" || item.sourceName === "us.ai"
    ? { ...item, source: item.source.replace(
      "        storage redis\n            name = Redis\n            runsOn:\n                compute",
      "        storage redis\n            name = Redis\n            runsOn:\n                compute\n        storage redis_replica\n            name = Redis replica\n            runsOn:\n                compute",
    ) }
    : item);
const ambiguousSnapshot = buildLanguageSnapshotResultFromSources(ambiguousSources, [coreLanguageSnapshot]);
const ambiguousBinding = linkProject({ snapshot: ambiguousSnapshot.snapshot, sources: ambiguousSources });
assert(ambiguousBinding.diagnostics.some(({ code }) => code === "FLOW_BINDING_AMBIGUOUS"));

const lateImport = linkProject({
  snapshot: snapshot.snapshot,
  sources: [...sources.filter(({ sourceName }) => sourceName !== "persistence-flow.ai"), source("persistence-flow.ai", `
flow persistence

actor user
import api from context application
bind cache from api
`)],
});
assert(lateImport.diagnostics.some(({ code, line }) => code === "FLOW_IMPORT_ORDER" && line === 4));

const forbiddenNestedBind = linkProject({
  snapshot: snapshot.snapshot,
  sources: [...sources.filter(({ sourceName }) => sourceName !== "persistence-flow.ai"), source("persistence-flow.ai", `
flow persistence

import api from context application

group = invalid
    bind cache from api
`)],
});
assert(forbiddenNestedBind.diagnostics.some(({ sourceName, line }) => sourceName === "persistence-flow.ai" && line === 6));

console.log("flow deployment index contracts passed");

function environment(id) {
  return source(`${id}.ai`, `
environment ${id}
    name = ${id}

deployment production
    compute:
        compute compute
            name = Compute

    cache:
        storage redis
            name = Redis
            runsOn:
                compute

    unrelated:
        infrastructureComponent unrelated
            name = Unrelated

route cacheRoute
    inbound:
        $to connectTo cache
        cache originalLink $from
`);
}

function assertNoErrors(diagnostics) {
  assert.deepEqual(diagnostics.filter((item) => item.level === undefined || item.level === "ERROR"), []);
}

function source(sourceName, sourceText) {
  return { sourceName, source: sourceText.trimStart() };
}
