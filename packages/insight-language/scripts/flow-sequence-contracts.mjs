import assert from "node:assert/strict";
import {
  coreLanguageSnapshot,
  flowSequenceDiagram,
  flowSequenceDiagrams,
  linkProject,
} from "../build/runtime/index.js";

const result = linkProject({
  snapshot: coreLanguageSnapshot,
  sources: [
    source("application.ai", `
context application

system platform
    name = Platform

    service api
        name = Public API
        technology = PostgreSQL
        description = Receives checkout requests
        links:
            -> worker
                call = process
            ~> worker
                via = completed

    service worker
        name = Worker
`),
    source("checkout-flow.ai", `
flow checkout
    name = Checkout request
    description = Customer checkout interaction

import api from context application
import worker from context application

actor customer
    name = Customer
    description = Places an order

customer -> api
    codeSymbol = submitCheckout
    codeSource = src/CheckoutController.ts
    description = Submits the checkout request
api -> worker
    call = process
    codeSymbol = processOrder
    codeSource = src/OrderService.ts
api <~ worker
    via = completed
    codeSymbol = publishCompleted
    codeSource = src/OrderWorker.ts
    description = Publishes the completion event
`),
    source("drift-flow.ai", `
flow drift

import api from context application

api -> ghost
`),
    source("structured-flow.ai", `
flow structured
    name = Structured interaction

import api from context application
import worker from context application

condition
    if = Work is available
        group = Process work
            loop = For each item
                api -> worker
                    call = process
            condition
                if = Checkout is required
                    ref checkout
                else
                    ref structured
    else
        ref drift
`),
  ],
});

const checkout = flowSequenceDiagram(result, "checkout");
assert(checkout);
assert.equal(checkout.title, "Checkout request");
assert.equal(checkout.description, "Customer checkout interaction");
assert.deepEqual(checkout.declaration, {
  sourceName: "checkout-flow.ai",
  line: 1,
  column: 1,
  endLine: 3,
  endColumn: 9,
});
assert.deepEqual(checkout.participants.map(({ localId, label, kind }) => [localId, label, kind]), [
  ["api", "Public API", "imported"],
  ["worker", "Worker", "imported"],
  ["customer", "Customer", "local"],
]);
assert.equal(checkout.participants[0].declaration.sourceName, "application.ai",
  "an imported participant must navigate to the represented C element");
assert.equal(checkout.participants[2].declaration.sourceName, "checkout-flow.ai",
  "a local participant must navigate to its flow declaration");
assert.deepEqual(checkout.participants[0].card, {
  title: "service",
  name: "Public API",
  subtitle: "PostgreSQL",
  description: "Receives checkout requests",
  iconId: "postgresql",
  light: { fill: "#438dd5", stroke: "#f4f4f4", text: "#f4f4f4" },
  dark: { fill: "#5A189A", stroke: "#2e2e2e", text: "#f4f4f4" },
});
assert.equal(checkout.participants[2].card.title, "actor");
assert.equal(checkout.participants[2].card.description, "Places an order");
assert.equal(checkout.participants[2].card.light.fill, "#08427B");
assert.deepEqual(checkout.steps.map(({ ordinal, label, codeSymbol, codeSource, description, asynchronous, traversalDirection, conformance }) => [
  ordinal,
  label,
  codeSymbol,
  codeSource,
  description,
  asynchronous,
  traversalDirection,
  conformance,
]), [
  [1, "submitCheckout", "submitCheckout", "src/CheckoutController.ts", "Submits the checkout request", false, "forward", "local"],
  [2, "processOrder", "processOrder", "src/OrderService.ts", undefined, false, "forward", "matched"],
  [3, "publishCompleted", "publishCompleted", "src/OrderWorker.ts", "Publishes the completion event", true, "reverse", "matched"],
]);
assert.equal(checkout.steps[2].source, checkout.participants[1].id,
  "a reverse authored arrow must traverse from the right participant");
assert.equal(checkout.steps[2].target, checkout.participants[0].id);

const drift = flowSequenceDiagram(result, "drift");
assert(drift);
assert.deepEqual(drift.participants.map(({ localId, kind }) => [localId, kind]), [
  ["api", "imported"],
  ["ghost", "unresolved"],
]);
assert.equal(drift.participants[1].card.title, "unresolved");
assert.equal(drift.participants[1].card.light.fill, "#999999");
assert.equal(drift.steps[0].conformance, "unresolved");
assert.equal(drift.steps[0].label, "", "an interaction without codeSymbol must not fall back to its operator");
assert.equal(drift.steps[0].codeSymbol, undefined);

const structured = flowSequenceDiagram(result, "structured");
assert(structured);
assert.equal(structured.steps.length, 1);
const structuredCondition = structured.body[0];
assert.equal(structuredCondition.kind, "condition");
const structuredGroup = structuredCondition.branches[0].body[0];
assert.equal(structuredGroup.kind, "group");
const structuredLoop = structuredGroup.body[0];
assert.equal(structuredLoop.kind, "loop");
assert.deepEqual(structuredLoop.body, [{ kind: "interaction", stepId: structured.steps[0].id }]);
const nestedCondition = structuredGroup.body[1];
assert.equal(nestedCondition.kind, "condition");
assert.deepEqual(nestedCondition.branches.map(({ kind, body }) => [kind, body[0].kind, body[0].title]), [
  ["if", "reference", "Checkout request"],
  ["else", "reference", "Structured interaction"],
]);
assert.deepEqual(nestedCondition.branches[0].body[0].declaration, checkout.declaration,
  "a resolved Flow reference must navigate to the target Flow declaration");
assert.equal(structuredCondition.branches[1].body[0].title, "drift");
assert.deepEqual(checkout.referencedBy.map(({ flowId, title, declaration }) => [flowId, title, declaration.sourceName]), [
  ["structured", "Structured interaction", "structured-flow.ai"],
]);
assert.deepEqual(drift.referencedBy.map(({ flowId }) => flowId), ["structured"]);
assert.equal(structured.referencedBy, undefined, "self references must not produce a navigation backlink");
assert.equal(flowSequenceDiagram(result, "absent"), undefined);
assert.deepEqual(flowSequenceDiagrams(result).map(({ id }) => id), ["checkout", "drift", "structured"]);

console.log("flow sequence contracts passed");

function source(sourceName, sourceText) {
  return { sourceName, source: sourceText.trimStart() };
}
