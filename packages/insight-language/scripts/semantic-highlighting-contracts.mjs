import assert from "node:assert/strict";
import {
  buildLanguageSnapshotFromSources,
  coreLanguageSnapshot,
  mergeLanguageSnapshots,
  semanticHighlightInsight,
} from "../build/runtime/index.js";

const cases = [
  highlightsSameTextByParserContext,
  highlightsOperatorsAndConstructorsByRuleContext,
  highlightsProjectionTermsByRuleContext,
  highlightsSharedDeploymentBindings,
  highlightsContextDeclarationWhileTyping,
  highlightsEnvironmentDeclarationAndImports,
  highlightsFlowDeclarationAndInteractions,
  highlightsFlowDeploymentBindings,
  highlightsNestedFlowControls,
  highlightsControlNamedAttributesAsPropertiesOutsideFlows,
  highlightsAbstractTypeModifier,
  highlightsAttributeNamesWhenValueIsInvalid,
  highlightsAnnotationNameWithoutAnnotationValue,
];

let failures = 0;
for (const testCase of cases) {
  try {
    testCase();
  } catch (error) {
    failures++;
    console.error(`${testCase.name} failed`);
    console.error(error);
  }
}

if (failures > 0) {
  process.exitCode = 1;
} else {
  console.log("semantic highlighting contract fixtures passed");
}

function highlightsSharedDeploymentBindings() {
  const tokens = tokensByText(`context demo
system example
    deployment:
        uses storage as orderLedger
        shares ledger from billing
`);
  assertToken(tokens, "orderLedger", "variable", ["declaration"]);
  assertToken(tokens, "shares", "operator");
  assertToken(tokens, "ledger", "variable");
  assertToken(tokens, "billing", "variable");
}

function highlightsSameTextByParserContext() {
  const source = `
context demo

name name
    name = API
`.trimStart();
  const tokens = tokensByText(source);

  assertToken(tokens, "name", "function");
  assertToken(tokens, "name", "variable", ["declaration"]);
  assertToken(tokens, "name", "property");
}

function highlightsOperatorsAndConstructorsByRuleContext() {
  const source = `
context demo

uses publicGateway
    name = API
    -> broker

broker queue
    name = Queue
`.trimStart();
  const tokens = tokensByText(source, operatorSnapshot());

  assertToken(tokens, "uses", "operator");
  assertToken(tokens, "publicGateway", "variable");
  assertToken(tokens, "->", "operator");
  assertToken(tokens, "broker", "variable");
  assertToken(tokens, "broker", "function");
}

function highlightsProjectionTermsByRuleContext() {
  const source = `
context infra

infrastructureComponent gateway
    route:
        $from originalLink cdn
        cdn connectTo $this in production from eu

route publicInbound
    outbound:
        $from originalLink $to in eu
`.trimStart();
  const tokens = tokensByText(source);

  assertToken(tokens, "$from", "variable");
  assertToken(tokens, "originalLink", "operator");
  assertToken(tokens, "connectTo", "operator");
  assertToken(tokens, "cdn", "property");
  assertToken(tokens, "$this", "variable");
  assertToken(tokens, "$to", "variable");
  assertToken(tokens, "$to", "variable");
}

function highlightsContextDeclarationWhileTyping() {
  const tokens = tokensByText("context demo");

  assertToken(tokens, "context", "keyword");
  assertToken(tokens, "demo", "variable", ["declaration"]);
}

function highlightsEnvironmentDeclarationAndImports() {
  const source = `
environment prod
    name = Production

import gateway from environment prod as prod_gateway
`.trimStart();
  const tokens = tokensByText(source);

  assertToken(tokens, "environment", "keyword");
  assertToken(tokens, "prod", "variable", ["declaration"]);
  assertToken(tokens, "prod", "variable");
  assertToken(tokens, "prod_gateway", "variable", ["declaration"]);
}

function highlightsFlowDeclarationAndInteractions() {
  const source = `
flow checkout

import storefront from context commerce

actor customer
    name = Customer

customer -> storefront
    description = Starts checkout
customer <- storefront
`.trimStart();
  const tokens = tokensByText(source);

  assertToken(tokens, "flow", "keyword");
  assertToken(tokens, "checkout", "variable", ["declaration"]);
  assertToken(tokens, "->", "operator");
  assertToken(tokens, "<-", "operator");
}

function highlightsNestedFlowControls() {
  const tokens = tokensByText(`flow checkout

condition
    if = Session exists
        group = Load project
            loop = For each source
                ref authenticate
    elseIf = Session expired
        ref refresh_session
    else
        ref authenticate
`);

  for (const keyword of ["condition", "if = ", "group = ", "loop = ", "ref", "elseIf = ", "else"]) {
    assertToken(tokens, keyword, "keyword");
  }
  for (const label of ["Session exists", "Load project", "For each source", "Session expired"]) {
    assertToken(tokens, label, "string");
  }
}

function highlightsFlowDeploymentBindings() {
  const tokens = tokensByText(`flow persistence

import api from context application
bind cache from api as project_database
`);
  assertToken(tokens, "bind", "keyword");
  assertToken(tokens, "cache", "variable");
  assertToken(tokens, "api", "variable");
  assertToken(tokens, "project_database", "variable", ["declaration"]);
}

function highlightsControlNamedAttributesAsPropertiesOutsideFlows() {
  const tokens = tokensByText(`context demo

system app
    group = Platform
`);

  assertToken(tokens, "group", "property");
}

function highlightsAbstractTypeModifier() {
  const tokens = tokensByText("define abstract type ExtensionPoint of Element\n");

  assertToken(tokens, "abstract", "keyword");
  assertToken(tokens, "ExtensionPoint", "type", ["declaration"]);
}

function highlightsAttributeNamesWhenValueIsInvalid() {
  const source = `
context demo

Element api
    name =
`.trimStart();
  const tokens = tokensByText(source);

  assertToken(tokens, "name", "property");
}

function highlightsAnnotationNameWithoutAnnotationValue() {
  const source = `
context demo

@deprecated(replace after migration)
Element api

@icon(postgresql)
Element database
`.trimStart();
  const tokens = tokensByText(source);

  assertToken(tokens, "@deprecated", "annotation");
  assertToken(tokens, "replace after migration", "string");
  assertToken(tokens, "@icon", "annotation");
  assertToken(tokens, "postgresql", "string");
}

function operatorSnapshot() {
  return mergeLanguageSnapshots([
    coreLanguageSnapshot,
    buildLanguageSnapshotFromSources([{
      sourceName: "operators.ai",
      source: `
define type Environment

define operator Uses of TypeSlotReference
    constructor uses Environment
        on Element
`.trimStart(),
    }]),
  ]);
}

function tokensByText(source, snapshot = coreLanguageSnapshot) {
  const lines = source.split("\n");
  const result = new Map();
  for (const token of semanticHighlightInsight(source, snapshot)) {
    const text = lines[token.line]?.slice(token.column, token.column + token.length);
    const items = result.get(text) ?? [];
    items.push(token);
    result.set(text, items);
  }
  return result;
}

function assertToken(tokens, text, type, modifiers = []) {
  const matching = tokens.get(text) ?? [];
  assert(
    matching.some((token) => token.type === type && sameModifiers(token.modifiers ?? [], modifiers)),
    `Expected ${text} as ${type}${modifiers.length === 0 ? "" : ` (${modifiers.join(", ")})`}; got ${matching.map(describeToken).join(", ")}`,
  );
}

function sameModifiers(left, right) {
  return left.length === right.length && left.every((item, index) => item === right[index]);
}

function describeToken(token) {
  const modifiers = token.modifiers?.length ? `:${token.modifiers.join(",")}` : "";
  return `${token.type}${modifiers}`;
}
