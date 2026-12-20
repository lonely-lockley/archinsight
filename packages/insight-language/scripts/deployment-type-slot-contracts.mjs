import assert from "node:assert/strict";
import {
  buildLanguageSnapshotResultFromSources,
  coreLanguageSnapshot,
  linkProject,
} from "../build/runtime/index.js";

deploymentBaseTypeOwnsSharedSlotContract();
deploymentSubtypesOwnIndependentSlotContracts();
missingRequiredSlotIsReportedOnDeployment();
undeclaredDeploymentSectionIsRejected();
legacyEnvironmentSlotContractsRemainSupported();
legacyRequiredEnvironmentSlotsAreValidatedPerDeployment();

console.log("deployment type slot contracts passed");

function deploymentBaseTypeOwnsSharedSlotContract() {
  const definitions = snapshot(`
extend type Deployment
    required Compute compute
    Storage storage
`);
  const result = linkProject({
    snapshot: definitions,
    sources: [
      source("eu.ai", `
environment eu
    name = Europe

deployment production
    compute:
        compute runtime
            name = Runtime
    storage:
        storage database
            name = Database
`),
      source("model.ai", `
context shop

deploymentProfile productionRuntime
    appliesTo:
        production from eu
    runsOn compute
    uses storage

system shop
    name = Shop
    deployment:
        uses productionRuntime
`),
    ],
  });
  assertNoErrors(result.diagnostics);
}

function deploymentSubtypesOwnIndependentSlotContracts() {
  const definitions = snapshot(`
define type ApplicationDeployment of Deployment
    constructor applicationDeployment
    required Compute compute

define type AnalyticsDeployment of Deployment
    constructor analyticsDeployment
    required Storage storage
`);
  const result = linkProject({
    snapshot: definitions,
    sources: [
      source("eu.ai", `
environment eu
    name = Europe

applicationDeployment production
    compute:
        compute runtime
            name = Runtime

analyticsDeployment analytics
    storage:
        storage warehouse
            name = Warehouse
`),
      source("model.ai", `
context shop

deploymentProfile applicationRuntime
    appliesTo:
        production from eu
    runsOn compute

deploymentProfile analyticsRuntime
    appliesTo:
        analytics from eu
    uses storage

system shop
    name = Shop

    service api
        name = API
        deployment:
            uses applicationRuntime

    service reporting
        name = Reporting
        deployment:
            uses analyticsRuntime
`),
    ],
  });
  assertNoErrors(result.diagnostics);

  const invalid = linkProject({
    snapshot: definitions,
    sources: [
      source("eu.ai", `
environment eu
    name = Europe

analyticsDeployment analytics
    storage:
        storage warehouse
            name = Warehouse
`),
      source("model.ai", `
context shop

deploymentProfile invalidRuntime
    appliesTo:
        analytics from eu
    runsOn compute

system shop
    name = Shop
    deployment:
        uses invalidRuntime
`),
    ],
  });
  assert(invalid.diagnostics.some((diagnostic) =>
    diagnostic.code === "UNDECLARED_IDENTIFIER"
    && diagnostic.message.includes("compute")
    && diagnostic.message.includes("AnalyticsDeployment")));
}

function missingRequiredSlotIsReportedOnDeployment() {
  const definitions = snapshot(`
extend type Deployment
    required Compute compute
`);
  const result = linkProject({
    snapshot: definitions,
    sources: [source("eu.ai", `
environment eu
    name = Europe

deployment production
    name = Production
`)],
  });
  const required = errors(result.diagnostics).filter((diagnostic) =>
    diagnostic.code === "REQUIRED_ATTRIBUTE_MISSING" && diagnostic.message.includes("compute"));
  assert.equal(required.length, 1);
  assert.equal(required[0]?.sourceName, "eu.ai");
  assert.equal(required[0]?.line, 4);
  assert.match(required[0]?.message ?? "", /Deployment/);
}

function undeclaredDeploymentSectionIsRejected() {
  const result = linkProject({
    snapshot: coreLanguageSnapshot,
    sources: [source("eu.ai", `
environment eu
    name = Europe

deployment production
    compte:
        compute runtime
            name = Runtime
`)],
  });
  const diagnostic = errors(result.diagnostics).find((item) =>
    item.code === "ATTRIBUTE_NOT_DECLARED" && item.message.includes("compte"));
  assert(diagnostic);
  assert.equal(diagnostic.sourceName, "eu.ai");
  assert.equal(diagnostic.line, 5);
}

function legacyEnvironmentSlotContractsRemainSupported() {
  const definitions = snapshot(`
extend type Environment
    Compute compute
`);
  const result = linkProject({
    snapshot: definitions,
    sources: [
      source("eu.ai", `
environment eu
    name = Europe

deployment production
    compute:
        compute runtime
            name = Runtime
`),
      source("model.ai", `
context shop

deploymentProfile runtime
    appliesTo:
        production from eu
    runsOn compute

system shop
    name = Shop
    deployment:
        uses runtime
`),
    ],
  });
  assertNoErrors(result.diagnostics);
}

function legacyRequiredEnvironmentSlotsAreValidatedPerDeployment() {
  const definitions = snapshot(`
extend type Environment
    required Compute compute
`);
  const valid = linkProject({
    snapshot: definitions,
    sources: [source("eu.ai", `
environment eu
    name = Europe

deployment production
    compute:
        compute runtime
            name = Runtime
`)],
  });
  assertNoErrors(valid.diagnostics);

  const invalid = linkProject({
    snapshot: definitions,
    sources: [source("eu.ai", `
environment eu
    name = Europe

deployment production
    name = Production
`)],
  });
  const required = errors(invalid.diagnostics).filter((diagnostic) =>
    diagnostic.code === "REQUIRED_ATTRIBUTE_MISSING" && diagnostic.message.includes("compute"));
  assert.equal(required.length, 1);
  assert.equal(required[0]?.line, 4);
  assert.match(required[0]?.message ?? "", /deployment type 'Deployment'/);
}

function snapshot(definitionSource) {
  const result = buildLanguageSnapshotResultFromSources([
    source("definitions.ai", definitionSource),
  ], [coreLanguageSnapshot]);
  assertNoErrors(result.diagnostics);
  return result.snapshot;
}

function errors(diagnostics) {
  return diagnostics.filter((diagnostic) => diagnostic.level === undefined || diagnostic.level === "ERROR");
}

function assertNoErrors(diagnostics) {
  assert.deepEqual(errors(diagnostics), []);
}

function source(sourceName, sourceText) {
  return { sourceName, source: sourceText.trimStart() };
}
