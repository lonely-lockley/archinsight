import assert from "node:assert/strict";
import {
  BUILTIN_VIEW_QUERIES,
  coreLanguageSnapshot,
  flowIndex,
  flowClassToken,
  flowStepClassToken,
  parseFlowClassToken,
  parseFlowStepClassToken,
  linkProject,
  renderGraphviz,
  selectGraph,
} from "../build/runtime/index.js";

const result = linkProject({
  snapshot: coreLanguageSnapshot,
  sources: [
    source("commerce.ai", `
context commerce

system shop
    name = Shop

    service storefront
        name = Storefront
        links:
            -> payments from billing
                call = authorize

        component checkout_controller
            name = Checkout controller
`),
    source("billing.ai", `
context billing

system billing
    name = Billing

    service payments
        name = Payments

        component payment_adapter
            name = Payment adapter
`),
    source("checkout-flow.ai", `
flow checkout

import checkout_controller from context commerce as storefront
import payment_adapter from context billing as payments

actor customer
    name = Customer

customer -> storefront
storefront -> payments
    call = authorize
storefront <- payments
    call = authorize
storefront ~> payments
    via = payment_requested
storefront ~> payments
    via = payment_requested
`),
  ],
});

assert.deepEqual(result.diagnostics.filter(({ level }) => level === undefined || level === "ERROR"), []);
assert.equal(result.edges.filter(({ projected }) => projected !== true).length, 1,
  "flow-only interactions must not enter the logical architecture graph");
assert.equal(parseFlowClassToken(flowClassToken("checkout")), "checkout");
assert.deepEqual(parseFlowStepClassToken(flowStepClassToken("checkout", 3, "reverse")), {
  flowId: "checkout", ordinal: 3, traversalDirection: "reverse",
});
assert.deepEqual(parseFlowStepClassToken(flowStepClassToken("checkout", 3, "reverse", 7, true)), {
  flowId: "checkout",
  ordinal: 3,
  traversalDirection: "reverse",
  playbackOrder: 7,
  playbackContinuousFromPrevious: true,
});

assertProjection("c1", { context: "commerce", tab: "commerce.ai", view: "c1" }, {
  source: "commerce/shop",
  target: "billing/billing",
});
assertProjection("c2", { context: "commerce", tab: "commerce.ai", view: "c2" }, {
  source: "commerce/storefront",
  target: "billing/billing",
});
assertProjection("c3", { context: "commerce", tab: "commerce.ai", view: "c3" }, {
  source: "commerce/checkout_controller",
  target: "billing/payments",
});

const parallelResult = linkProject({
  snapshot: coreLanguageSnapshot,
  sources: [
    source("parallel.ai", `
context parallel

system platform
    name = Platform

    service web
        name = Web
        links:
            -> api
                call = load_ui
            -> api
                call = invoke_api
            ~> api
                via = audit_started
            ~> api
                via = audit_completed

    service api
        name = API
`),
    source("parallel-flow.ai", `
flow parallel_calls

import web from context parallel
import api from context parallel

web -> api
web <- api
web ~> api
`),
  ],
});

assert.deepEqual(parallelResult.diagnostics.filter(({ code }) => code.startsWith("FLOW_")), [],
  "several compatible wires of the same kind must not be reported as ambiguous");
const parallelFlow = parallelResult.flows[0];
assert.deepEqual(parallelFlow.interactions.map(({ conformance, matchedEdgeIds }) =>
  [conformance, matchedEdgeIds.length]), [["matched", 2], ["matched", 2], ["matched", 2]],
"one flow interaction must participate in every compatible wire of its own kind");
const parallelLogicalEdges = parallelResult.edges.filter(({ projected }) => projected !== true);
assert(parallelLogicalEdges.every((edge) =>
  JSON.stringify(flowIndex(parallelResult).logicalSteps(edge.id)
    .filter(({ flow }) => flow.id === "parallel_calls")
    .map(({ interaction }) => interaction.ordinal)) === JSON.stringify(edge.operator === "->" ? [1, 2] : [3])
), "the linker participation index must attach the flow interaction to every compatible logical wire");
const parallelGraph = selectGraph(parallelResult, {
  context: "parallel",
  tab: "parallel.ai",
  view: "c2",
}, BUILTIN_VIEW_QUERIES.c2);
const parallelSync = parallelGraph.edges.filter(({ edge }) => edge.operator === "->");
const parallelAsync = parallelGraph.edges.filter(({ edge }) => edge.operator === "~>");
assert.equal(parallelSync.length, 2);
assert.equal(parallelAsync.length, 2);
assert(parallelSync.every(({ flowParticipations }) =>
  JSON.stringify(flowParticipations
    ?.filter(({ flowId }) => flowId === "parallel_calls")
    .map(({ ordinal, playbackOrder }) => [ordinal, playbackOrder])) === JSON.stringify([[1, 1], [2, 2]])
), "every compatible sync wire must expose the same request/reply steps and playback phases");
assert(parallelAsync.every(({ flowParticipations }) =>
  flowParticipations?.some(({ flowId, ordinal, playbackOrder }) =>
    flowId === "parallel_calls" && ordinal === 3 && playbackOrder === 3
  )
), "every compatible async wire must expose the same flow step and playback phase");
assert(parallelSync.every(({ flowParticipations }) =>
  flowParticipations?.every(({ ordinal }) => ordinal !== 3)
), "async flow steps must not leak onto sync wires");
assert(parallelAsync.every(({ flowParticipations }) =>
  flowParticipations?.every(({ ordinal }) => ordinal !== 1 && ordinal !== 2)
), "sync flow steps must not leak onto async wires");

const rolledResult = linkProject({
  snapshot: coreLanguageSnapshot,
  sources: [
    source("rolled.ai", `
context rolled

system platform
    name = Platform

    service web
        name = Web

        component project_page
            name = Project page
            links:
                -> project_api
                    call = load_project
                ~> project_events
                    via = project_opened

        component settings_page
            name = Settings page
            links:
                -> settings_api
                    call = save_settings
                ~> settings_events
                    via = settings_saved

    service backend
        name = Backend

        component project_api
            name = Project API

        component settings_api
            name = Settings API

        component project_events
            name = Project events

        component settings_events
            name = Settings events
`),
    source("rolled-flow.ai", `
flow rolled_calls

import project_page from context rolled
import project_api from context rolled
import project_events from context rolled

project_page -> project_api
    call = load_project
project_page ~> project_events
    via = project_opened
`),
  ],
});

const rolledFlow = rolledResult.flows[0];
assert.deepEqual(rolledFlow.interactions.map(({ matchedEdgeIds }) => matchedEdgeIds.length), [1, 1],
  "component-level interactions must remain linked to their exact declared wires");
const rolledGraph = selectGraph(rolledResult, {
  context: "rolled",
  tab: "rolled.ai",
  view: "c2",
}, BUILTIN_VIEW_QUERIES.c2);
const rolledSync = rolledGraph.edges.filter(({ edge }) => edge.operator === "->");
const rolledAsync = rolledGraph.edges.filter(({ edge }) => edge.operator === "~>");
assert.equal(rolledSync.length, 2);
assert.equal(rolledAsync.length, 2);
assert(rolledSync.every(({ flowParticipations }) =>
  flowParticipations?.some(({ flowId, ordinal, playbackOrder }) =>
    flowId === "rolled_calls" && ordinal === 1 && playbackOrder === 1
  )
), "a rolled-up sync step must participate in every parallel sync edge between the visible endpoints");
assert(rolledAsync.every(({ flowParticipations }) =>
  flowParticipations?.some(({ flowId, ordinal, playbackOrder }) =>
    flowId === "rolled_calls" && ordinal === 2 && playbackOrder === 2
  )
), "a rolled-up async step must participate in every parallel async edge between the visible endpoints");
assert(rolledSync.every(({ flowParticipations }) => flowParticipations?.every(({ ordinal }) => ordinal !== 2)));
assert(rolledAsync.every(({ flowParticipations }) => flowParticipations?.every(({ ordinal }) => ordinal !== 1)));

console.log("flow projection contracts passed");

function assertProjection(view, scope, endpoints) {
  const graph = selectGraph(result, scope, BUILTIN_VIEW_QUERIES[view]);
  const sync = graph.edges.find(({ edge, observedOnly }) => edge.operator === "->" && observedOnly !== true);
  const async = graph.edges.find(({ edge, observedOnly }) => edge.operator === "~>" && observedOnly === true);

  assert(sync, `${view}: declared-and-observed sync edge is missing`);
  assert(async, `${view}: observed-only async edge is missing`);
  assert.deepEqual([sync.source, sync.target], [endpoints.source, endpoints.target]);
  assert.deepEqual([async.source, async.target], [endpoints.source, endpoints.target]);
  assert.deepEqual(sync.flowParticipations.map(({ ordinal, traversalDirection, playbackOrder, playbackContinuousFromPrevious }) =>
    [ordinal, traversalDirection, playbackOrder, playbackContinuousFromPrevious]), [
    [2, "forward", 1, false],
    [3, "reverse", 2, true],
  ]);
  assert.deepEqual(async.flowParticipations.map(({ ordinal, playbackOrder, playbackContinuousFromPrevious }) =>
    [ordinal, playbackOrder, playbackContinuousFromPrevious]), [
    [4, 3, true],
    [5, 4, false],
  ]);
  assert.equal(graph.elements["checkout-flow.ai"], undefined);
  assert.equal(graph.elements.customer, undefined);
  assert(graph.elements[endpoints.source]);
  assert(graph.elements[endpoints.target]);
  assert(graph.externalElements.includes(endpoints.target));

  const dot = renderGraphviz(result, graph, "light");
  assert(dot.includes("Observed in a flow; no declared wire"));
  assert.match(dot, /style="dotted"/);
  assert(dot.includes(flowClassToken("checkout")));
  assert(dot.includes(flowStepClassToken("checkout", 2, "forward")));
  assert(dot.includes(flowStepClassToken("checkout", 3, "reverse")));
}

function source(sourceName, sourceText) {
  return { sourceName, source: sourceText.trimStart() };
}
