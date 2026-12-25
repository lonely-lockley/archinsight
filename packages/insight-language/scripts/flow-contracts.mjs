import assert from "node:assert/strict";
import {
  buildLanguageSnapshotResultFromSources,
  coreLanguageSnapshot,
  flowIndex,
  linkProject,
  ProjectLinkerState,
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
            ~> payments from billing
                via = payment_requested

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
    name = Checkout

import checkout_controller from context commerce as storefront
import payment_adapter from context billing as payments

actor customer
    name = Customer

customer -> storefront
    description = Starts checkout
storefront -> payments
    call = authorize
storefront <- payments
    call = authorize
storefront ~> payments
    via = payment_requested
payments -> storefront
    call = callback
`),
  ],
});

assert.deepEqual(result.contexts.map(({ id }) => id).sort(), ["billing", "commerce"]);
assert.equal(result.graph.node("checkout-flow.ai")?.kind, "source", "a flow source must not become a synthetic model context");
assert.equal(result.flows.length, 1);
const flow = result.flows[0];
assert.equal(flow.id, "checkout");
assert.equal(flow.attributes.name?.[0], "Checkout");
assert.deepEqual(flow.participants.map(({ localId, kind }) => [localId, kind]), [
  ["storefront", "imported"],
  ["payments", "imported"],
  ["customer", "local"],
]);
assert.deepEqual(flow.interactions.map(({ ordinal, authoredOperator, conformance }) =>
  [ordinal, authoredOperator, conformance]), [
  [1, "->", "local"],
  [2, "->", "matched"],
  [3, "<-", "matched"],
  [4, "~>", "matched"],
  [5, "->", "missing"],
]);
assert(flow.interactions.every(({ id }) => /^flow-interaction-[0-9a-f]{32}$/.test(id)));
assert.equal(new Set(flow.interactions.map(({ id }) => id)).size, flow.interactions.length);
assert.equal(flow.interactions[1].type, "SyncWire");
assert.deepEqual(flow.interactions[1].attributes.model, ["sync"]);

const response = flow.interactions[2];
assert.equal(response.logicalSource, "commerce/checkout_controller");
assert.equal(response.logicalTarget, "billing/payment_adapter");
assert.equal(response.traversalSource, "billing/payment_adapter");
assert.equal(response.traversalTarget, "commerce/checkout_controller");
assert.equal(response.traversalDirection, "reverse");

const syncWire = result.edges.find(({ operator, projected }) => operator === "->" && projected !== true);
const asyncWire = result.edges.find(({ operator, projected }) => operator === "~>" && projected !== true);
assert(syncWire !== undefined);
assert(asyncWire !== undefined);
assert.deepEqual(flowIndex(result).logicalSteps(syncWire.id).map(({ interaction: { ordinal, traversalDirection } }) =>
  [ordinal, traversalDirection]), [[2, "forward"], [3, "reverse"]]);
assert.deepEqual(flowIndex(result).logicalSteps(asyncWire.id).map(({ interaction }) => interaction.ordinal), [4]);

assert.deepEqual(result.diagnostics.filter(({ code }) => code.startsWith("FLOW_")), [{
  level: "WARNING",
  code: "FLOW_WIRE_MISSING",
  message: "Flow interaction 'payments -> storefront' has no compatible declared wire",
  sourceName: "checkout-flow.ai",
  line: 18,
  column: 1,
  endLine: 18,
  endColumn: 23,
}]);

const relinked = linkProject({
  snapshot: coreLanguageSnapshot,
  sources: [
    source("checkout-flow.ai", `flow checkout

import checkout_controller from context commerce as storefront
import payment_adapter from context billing as payments

storefront -> payments
    call = authorize
`),
    source("billing.ai", `context billing
system billing
    name = Billing
    service payments
        name = Payments
        component payment_adapter
            name = Payment adapter
`),
    source("commerce.ai", `context commerce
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
  ],
});
assert.equal(relinked.flows[0].interactions[0].id,
  linkProject({ snapshot: coreLanguageSnapshot, sources: resultSourceSubset() }).flows[0].interactions[0].id,
  "flow interaction identity must depend on source provenance, not project source order");

const incrementalFlow = new ProjectLinkerState({ snapshot: coreLanguageSnapshot, sources: resultSourceSubset() });
const changedFlow = incrementalFlow.replaceSource(source("checkout-flow.ai", `
flow checkout

import checkout_controller from context commerce as storefront
import payment_adapter from context billing as payments

storefront -> payments
    call = capture
`));
assert.equal(changedFlow.result.flows[0].interactions[0].conformance, "missing");
assert(changedFlow.relinkedSources.has("checkout-flow.ai"));

const incrementalWire = new ProjectLinkerState({ snapshot: coreLanguageSnapshot, sources: resultSourceSubset() });
const stableFlow = incrementalWire.result().flows[0];
const changedWire = incrementalWire.replaceSource(source("commerce.ai", `
context commerce
system shop
    name = Shop
    service storefront
        name = Storefront
        links:
            -> payments from billing
                call = capture
        component checkout_controller
            name = Checkout controller
`));
assert.strictEqual(changedWire.result.flows[0], stableFlow,
  "C-level wire edits must not relink authored flows in real time");
assert.equal(changedWire.result.flows[0].interactions[0].conformance, "matched",
  "flow drift after a C-level wire edit is reported separately");
assert.equal(changedWire.relinkedSources.has("checkout-flow.ai"), false);

const removedParticipantState = new ProjectLinkerState({ snapshot: coreLanguageSnapshot, sources: resultSourceSubset() });
const removedParticipant = removedParticipantState.replaceSource(source("billing.ai", `
context billing
system billing
    name = Billing
    service payments
        name = Payments
`));
assert(removedParticipant.relinkedSources.has("checkout-flow.ai"),
  "losing a participant identity must relink only the flows that reference it");
assert.equal(removedParticipant.result.flows[0].interactions[0].conformance, "unresolved");

const structured = linkProject({
  snapshot: coreLanguageSnapshot,
  sources: [
    ...resultSourceSubset().map((item) => item.sourceName === "checkout-flow.ai"
      ? { ...item, source: `${item.source}\n\nref structured\n` }
      : item),
    source("structured-flow.ai", `
flow structured
    name = Structured flow

import checkout_controller from context commerce as storefront
import payment_adapter from context billing as payments

ref checkout

condition
    if = Session exists
        group = Load project
            loop = For each source
                storefront -> payments
                    call = authorize
            condition
                if = Project is active
                    ref checkout
                elseIf = Project needs refresh
                    storefront <- payments
                        call = authorize
                else
                    ref structured
    else
        ref checkout
`),
  ],
});
const structuredFlow = structured.flows.find(({ id }) => id === "structured");
assert(structuredFlow);
assert.deepEqual(structuredFlow.interactions.map(({ ordinal, authoredOperator }) => [ordinal, authoredOperator]), [
  [1, "->"],
  [2, "<-"],
]);
assert.equal(structuredFlow.body[0].kind, "reference");
assert.equal(structuredFlow.body[0].targetFlowId, "checkout");
assert.equal(structuredFlow.body[0].resolved, true, "a Flow may use another Flow as its top-level input");
const outerCondition = structuredFlow.body[1];
assert.equal(outerCondition.kind, "condition");
assert.equal(outerCondition.branches.length, 2);
assert.equal(outerCondition.branches[0].kind, "if");
const group = outerCondition.branches[0].body[0];
assert.equal(group.kind, "group");
const loop = group.body[0];
assert.equal(loop.kind, "loop");
assert.equal(loop.body[0].kind, "interaction");
const nestedCondition = group.body[1];
assert.equal(nestedCondition.kind, "condition");
assert.deepEqual(nestedCondition.branches.map(({ kind, label }) => [kind, label]), [
  ["if", "Project is active"],
  ["else-if", "Project needs refresh"],
  ["else", ""],
]);
assert.equal(nestedCondition.branches[0].body[0].kind, "reference");
assert.equal(nestedCondition.branches[0].body[0].resolved, true);
assert.equal(nestedCondition.branches[2].body[0].targetFlowId, "structured", "self references remain finite leaf nodes");

const invalidStructure = linkProject({
  snapshot: coreLanguageSnapshot,
  sources: [source("invalid-structure.ai", `
flow invalid_structure

condition
    else
        ref missing_flow
    if = Too late
`)],
});
assert.deepEqual(invalidStructure.diagnostics.filter(({ code }) => code.startsWith("FLOW_CONDITION_") || code === "FLOW_REFERENCE_NOT_FOUND").map(({ code }) => code), [
  "FLOW_CONDITION_IF_REQUIRED",
  "FLOW_CONDITION_ELSE_MUST_BE_LAST",
  "FLOW_REFERENCE_NOT_FOUND",
]);
assert.equal(invalidStructure.diagnostics.find(({ code }) => code === "FLOW_REFERENCE_NOT_FOUND")?.level ?? "ERROR", "ERROR",
  "an unresolved Flow reference must be a linker error");

const missingReciprocalReference = linkProject({
  snapshot: coreLanguageSnapshot,
  sources: [
    source("caller-flow.ai", `
flow caller

ref callee
`),
    source("callee-flow.ai", `
flow callee
`),
  ],
});
assert.deepEqual(missingReciprocalReference.diagnostics.filter(({ code }) => code === "FLOW_REFERENCE_RECIPROCAL_MISSING"), [{
  code: "FLOW_REFERENCE_RECIPROCAL_MISSING",
  message: "Referenced flow 'callee' must declare a reciprocal ref to 'caller'",
  sourceName: "caller-flow.ai",
  line: 3,
  column: 5,
  endLine: 3,
  endColumn: 11,
}]);

const reciprocalNestedReference = linkProject({
  snapshot: coreLanguageSnapshot,
  sources: [
    source("caller-flow.ai", `
flow caller

ref callee
`),
    source("callee-flow.ai", `
flow callee

condition
    if = Completed
        ref caller
`),
  ],
});
assert.equal(reciprocalNestedReference.diagnostics.some(({ code }) => code === "FLOW_REFERENCE_RECIPROCAL_MISSING"), false,
  "a reciprocal ref nested in a condition branch must satisfy the linker invariant");

const invalid = linkProject({
  snapshot: coreLanguageSnapshot,
  sources: [
    source("invalid-model.ai", `
context invalid_model

system app
    name = App

storage redis
    name = Redis
`),
    source("invalid-flow.ai", `
flow invalid
    bogus = nope

import app from context invalid_model
import redis from context invalid_model

actor customer
customer -> app
    via = wrong_attribute
app +> customer
redis -> app
`),
  ],
});
assert.deepEqual(invalid.diagnostics.filter(({ code }) => [
  "ATTRIBUTE_NOT_DECLARED",
  "REQUIRED_ATTRIBUTE_MISSING",
  "FLOW_PARTICIPANT_TYPE_INVALID",
  "FLOW_OPERATOR_NOT_DECLARED",
].includes(code)), [
  {
    code: "FLOW_OPERATOR_NOT_DECLARED",
    message: "Unknown flow interaction operator '+>'",
    sourceName: "invalid-flow.ai",
    line: 10,
    column: 5,
    endLine: 10,
    endColumn: 7,
  },
  {
    code: "ATTRIBUTE_NOT_DECLARED",
    message: "Attribute 'bogus' is not declared on type 'Flow'",
    sourceName: "invalid-flow.ai",
    line: 2,
    column: 5,
    endLine: 2,
    endColumn: 10,
  },
  {
    code: "FLOW_PARTICIPANT_TYPE_INVALID",
    message: "Imported element 'redis' of type 'Storage' is not a C1-C3 flow participant",
    sourceName: "invalid-flow.ai",
    line: 5,
    column: 8,
    endLine: 5,
    endColumn: 13,
  },
  {
    code: "REQUIRED_ATTRIBUTE_MISSING",
    message: "Required attribute 'name' is missing on type 'Actor'",
    sourceName: "invalid-flow.ai",
    line: 7,
    column: 1,
    endLine: 7,
    endColumn: 16,
  },
  {
    code: "ATTRIBUTE_NOT_DECLARED",
    message: "Attribute 'via' is not declared on type 'SyncWire'",
    sourceName: "invalid-flow.ai",
    line: 9,
    column: 5,
    endLine: 9,
    endColumn: 8,
  },
]);

const infrastructureTypes = buildLanguageSnapshotResultFromSources([
  source("framework.ai", `
define type RedisCache of Storage
    constructor redisCache
`),
], [coreLanguageSnapshot]);
assert.deepEqual(infrastructureTypes.diagnostics, []);
const bindHint = ". Use 'bind <use> from <owner>' when an imported logical owner has a matching effective deployment use.";
for (const [constructor, hint] of [["storage", bindHint], ["redisCache", bindHint], ["deployment", ""]]) {
  const result = linkProject({
    snapshot: infrastructureTypes.snapshot,
    sources: [source("local-infrastructure.ai", `
flow example

${constructor} resource
    name = Resource
`)],
  });
  assert.deepEqual(result.diagnostics, [{
    code: "FLOW_PARTICIPANT_TYPE_INVALID",
    message: `Flow-local participant constructor '${constructor}' must create a C1-C3 flow participant${hint}`,
    sourceName: "local-infrastructure.ai",
    line: 3,
    column: 1,
    endLine: 3,
    endColumn: constructor.length + 1,
  }]);
}

console.log("flow contracts passed");

function resultSourceSubset() {
  return [
    source("commerce.ai", `context commerce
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
    source("billing.ai", `context billing
system billing
    name = Billing
    service payments
        name = Payments
        component payment_adapter
            name = Payment adapter
`),
    source("checkout-flow.ai", `flow checkout

import checkout_controller from context commerce as storefront
import payment_adapter from context billing as payments

storefront -> payments
    call = authorize
`),
  ];
}

function source(sourceName, sourceText) {
  return { sourceName, source: sourceText.trimStart() };
}
