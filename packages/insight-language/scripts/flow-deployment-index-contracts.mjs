import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildLanguageSnapshotResultFromSources,
  coreLanguageSnapshot,
  flowInfrastructureImpactMetadata,
  linkProject,
  projectFlowsOntoRenderGraph,
  ProjectLinkerState,
  renderGraphviz,
  selectGraph,
} from "../build/runtime/index.js";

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
];

const snapshot = buildLanguageSnapshotResultFromSources(sources, [coreLanguageSnapshot]);
assertNoErrors(snapshot.diagnostics);
const result = linkProject({ snapshot: snapshot.snapshot, sources });
assertNoErrors(result.diagnostics);
const deploymentContainerQuery = readFileSync(
  new URL("../../../src/main/resources/com/github/lonelylockley/insight/builtin-views/deployment-container.aiq", import.meta.url),
  "utf8",
);

const checkout = result.flows.find(({ id }) => id === "checkout");
const reporting = result.flows.find(({ id }) => id === "reporting");
assert(checkout);
assert(reporting);
const impactMetadata = flowInfrastructureImpactMetadata(result);
assert.deepEqual(impactMetadata["eu/redis"].map(({ flowId, environment, kinds }) => [flowId, environment, kinds]), [
  ["checkout", "eu", ["route"]],
  ["reporting", "eu", ["route"]],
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

for (const interaction of [checkoutMapped, checkoutResponse, reportingMapped]) {
  const physical = Object.values(result.flowParticipationsByDeploymentEdge).flat()
    .filter(({ interactionId }) => interactionId === interaction.id);
  assert(physical.length > 0, "a routed flow step must index its physical deployment edges");
  assert.deepEqual(new Set(physical.map(({ environment }) => environment)), new Set(["eu", "us"]));
  assert(physical.every(({ logicalEdgeId }) => interaction.matchedEdgeIds.includes(logicalEdgeId)));
}

const euGraph = selectGraph(
  result,
  { context: "application", tab: "application.ai", view: "deployment-container", environment: "eu" },
  deploymentContainerQuery,
);
assert(euGraph.edges.some(({ edge, flowParticipations }) =>
  result.flowParticipationsByDeploymentEdge[edge.id]?.length > 0
    && flowParticipations?.some(({ flowId }) => flowId === "checkout") === true
), "deployment diagrams must carry flow participation metadata on physical edges");
const euCheckoutRealization = result.flowRealizationsByFlow.checkout.find(({ interactionId, environment }) =>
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
  const participation = result.flowParticipationsByDeploymentEdge[id]?.find(({ interactionId, environment }) =>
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
const euReverseComponentRealization = result.flowRealizationsByFlow.checkout.find(({ interactionId, environment }) =>
  interactionId === checkoutReverseComponent.id && environment === "eu"
);
assert(euReverseComponentRealization);
assert.deepEqual(euReverseComponentRealization.deploymentEdgeIds.map((id) => {
  const edge = result.edges.find((candidate) => candidate.id === id);
  const participation = result.flowParticipationsByDeploymentEdge[id]?.find(({ interactionId, environment }) =>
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
const allEnvironmentPhysicalGraph = projectFlowsOntoRenderGraph(result, {
  context: "application",
  elements: Object.fromEntries(result.elements.map((element) => [element.id, element])),
  edges: result.edges
    .filter((edge) => result.flowParticipationsByDeploymentEdge[edge.id]?.some(({ flowId }) => flowId === "checkout"))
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
  const redisExposures = result.flowExposuresByInfrastructure[redisId] ?? [];
  assert.deepEqual(
    new Set(redisExposures.filter(({ kind }) => kind === "route").map(({ flowId }) => flowId)),
    new Set(["checkout", "reporting"]),
    `${redisId} failure impact must include every routed flow`,
  );
  assert(redisExposures.every(({ evidencePath }) => evidencePath.includes(redisId)));

  const unrelatedId = `${environmentId}/unrelated`;
  assert.equal(result.flowExposuresByInfrastructure[unrelatedId], undefined,
    "unrelated infrastructure must not be reported as flow impact");
}

assert.deepEqual(
  result.flowRealizationsByFlow.checkout
    .filter(({ interactionId }) => interactionId === checkoutMapped.id)
    .map(({ environment, status }) => [environment, status]),
  [["eu", "mapped"], ["us", "mapped"]],
);
assert.deepEqual(
  result.flowRealizationsByFlow.checkout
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
    (incrementallyUpdated.flowExposuresByInfrastructure[`${environmentId}/redis`] ?? [])
      .some(({ flowId }) => flowId === "reporting"),
    false,
    "incremental flow relinking must remove stale infrastructure impact",
  );
}
assert(incrementallyUpdated.flowRealizationsByFlow.reporting.every(({ status, reason }) =>
  status === "unmapped" && reason === "missing-wire"
));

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
