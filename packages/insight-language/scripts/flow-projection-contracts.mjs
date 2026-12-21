import assert from "node:assert/strict";
import {
  BUILTIN_VIEW_QUERIES,
  coreLanguageSnapshot,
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
