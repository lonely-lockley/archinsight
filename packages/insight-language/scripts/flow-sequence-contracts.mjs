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

customer -> api
api -> worker
    call = process
api <~ worker
    via = completed
`),
    source("drift-flow.ai", `
flow drift

import api from context application

api -> ghost
`),
  ],
});

const checkout = flowSequenceDiagram(result, "checkout");
assert(checkout);
assert.equal(checkout.title, "Checkout request");
assert.equal(checkout.description, "Customer checkout interaction");
assert.deepEqual(checkout.participants.map(({ localId, label, kind }) => [localId, label, kind]), [
  ["api", "Public API", "imported"],
  ["worker", "Worker", "imported"],
  ["customer", "Customer", "local"],
]);
assert.deepEqual(checkout.steps.map(({ ordinal, label, asynchronous, traversalDirection, conformance }) => [
  ordinal,
  label,
  asynchronous,
  traversalDirection,
  conformance,
]), [
  [1, "->", false, "forward", "local"],
  [2, "process", false, "forward", "matched"],
  [3, "completed", true, "reverse", "matched"],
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
assert.equal(drift.steps[0].conformance, "unresolved");
assert.equal(flowSequenceDiagram(result, "absent"), undefined);
assert.deepEqual(flowSequenceDiagrams(result).map(({ id }) => id), ["checkout", "drift"]);

console.log("flow sequence contracts passed");

function source(sourceName, sourceText) {
  return { sourceName, source: sourceText.trimStart() };
}
