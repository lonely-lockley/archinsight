import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  AiqQueryError,
  deploymentEnvironmentsForElement,
  deploymentOccurrenceEnvironmentsForElement,
  deploymentFocusElementIds,
  diagramElementMetadata,
  diagramQuickActionMetadata,
  discoverDeploymentEnvironments,
  flowSequenceDiagram,
  renderDiagramDiffGraphvizArtifact,
  renderGraphvizArtifact,
  resolveBuiltinView,
  selectDeploymentGraph,
  selectElementDrillDown,
  selectIsolatedElementGraph,
  selectPathGraph,
  type DiagramElementQuickActionMetadata,
  type DiagramDiff,
  type QueryParameterValue,
  type QueryResult,
  type RenderGraph,
  type FlowSequenceDiagram,
  type FlowSequenceBodyItem,
  type LinkProjectResult,
  type QueryScope,
} from "@insight/language";
import { openGitVersionedRepository } from "@archinsight/git";
import { searchTechnologyIcons, technologyIconCatalog } from "@archinsight/icons";
import {
  attributeVersionedDiagramDiff,
  buildVersionedDiagramDiff,
} from "@archinsight/workbench/versioned-diagram-diff-service";
import { createFlowSequenceRenderer } from "@archinsight/workbench/flow-sequence-renderer";
import type { HtmlDiagramBundleInput } from "@archinsight/workbench/html-bundle";
import {
  outputFormat,
  quickActionOutputFormat,
  queryOutputFormat,
  renderFormat,
  skillTarget,
  type ParsedArgs,
} from "./cli-arguments.js";
import { CliError } from "./cli-error.js";
import {
  diagnosticSummary,
  exitWithDiagnostics,
  formatDiagnostics,
  formatGraph,
  formatQueryTableCsv,
  formatQueryTableText,
  formatStructure,
  hasErrors,
  linkerFinishedLine,
  projectStructure,
  renderFinishedLine,
  renderPng,
  renderSvg,
  writeBinaryOutput,
  writeOutput,
} from "./cli-output.js";
import {
  analyzeProjectSourcesAsync,
  declaredDeploymentEnvironments,
  formatDeploymentEnvironments,
  loadProject,
  projectHasSource,
  projectPath,
  selectedGraph,
  selectedBuiltinViewScope,
  selectedQuery,
  selectedSource,
  type DeploymentEnvironmentEntry,
  type LoadedProject,
} from "./project-runtime.js";
import { resolveRenderTheme } from "./system-theme.js";
import { formatFlowRootInventory, inventoryFlowRoots } from "./flow-root-inventory.js";
import {
  flowEdgeParticipationJson,
  flowEdgeParticipationReports,
  formatFlowEdgeParticipation,
  graphWithFlowCounts,
} from "./flow-edge-participation.js";

function loadCliProject(args: ParsedArgs): Promise<LoadedProject> {
  return loadProject(projectPath(args), {
    disabled: args.noCache,
    ...(args.cacheDirectory === undefined ? {} : { directory: args.cacheDirectory }),
  });
}

export async function runLink(args: ParsedArgs): Promise<void> {
  const project = await loadCliProject(args);
  const format = outputFormat(args.format, "text");
  if (format === "json") {
    await writeOutput(args.output, JSON.stringify({
      diagnostics: project.diagnostics,
      summary: diagnosticSummary(project.diagnostics),
    }, null, 2));
    process.stderr.write(linkerFinishedLine(project.diagnostics));
  } else {
    const report = formatDiagnostics(project.diagnostics) + linkerFinishedLine(project.diagnostics);
    if (args.output === undefined || args.output === "-") {
      process.stderr.write(report);
    } else {
      await writeOutput(args.output, report);
      process.stderr.write(linkerFinishedLine(project.diagnostics));
    }
  }
  exitWithDiagnostics(project.diagnostics);
}

export async function runFlow(args: ParsedArgs): Promise<void> {
  if (args.flowAction === undefined) {
    throw new CliError("Usage: archinsight flow <roots|list> [project-dir] [options]");
  }
  const project = await loadCliProject(args);
  if (hasErrors(project.diagnostics)) {
    process.stderr.write(formatDiagnostics(project.diagnostics));
    process.exitCode = 1;
    return;
  }
  const format = outputFormat(args.format, "text");
  if (args.flowAction === "roots") {
    const inventory = await inventoryFlowRoots(project.root, project.result.flows);
    await writeOutput(args.output, format === "json" ? `${JSON.stringify(inventory, null, 2)}\n` : formatFlowRootInventory(inventory));
    return;
  }
  requiredOption(args.edges[0], "--edge", "Flow list");
  const warnings = project.diagnostics.filter((diagnostic) => diagnostic.level === "WARNING" || diagnostic.level === "NOTE");
  if (warnings.length > 0) process.stderr.write(formatDiagnostics(warnings));
  const scoped = args.tab !== undefined || args.context !== undefined || args.view !== undefined
    || args.environment !== undefined || args.queryFile !== undefined;
  const scope = scoped ? {
    graph: await selectedGraph(project, args, await queryParameters(args), "routes"),
    description: flowScopeDescription(args),
  } : undefined;
  const reports = flowEdgeParticipationReports(project.result, args.edges, scope);
  await writeOutput(args.output, format === "json"
    ? `${JSON.stringify(flowEdgeParticipationJson(reports), null, 2)}\n`
    : reports.map(formatFlowEdgeParticipation).join(""));
}

export async function runRender(args: ParsedArgs): Promise<void> {
  const project = await loadCliProject(args);
  process.stderr.write(formatDiagnostics(project.diagnostics));
  process.stderr.write(linkerFinishedLine(project.diagnostics));
  if (hasErrors(project.diagnostics)) {
    process.stderr.write(renderFinishedLine(false, "diagram was not rendered because the project has errors"));
    process.exitCode = 1;
    return;
  }
  try {
    const flow = selectedRenderFlow(project, args);
    if (flow !== undefined) {
      await renderFlow(project, args, flow.id);
      process.stderr.write(renderFinishedLine(true, "flow sequence rendered successfully"));
      return;
    }
    const format = renderFormat(args.format, "dot");
    const graph = await selectedGraph(project, args, {}, format === "html" || format === "json" ? "routes" : "interactions");
    const theme = await resolveRenderTheme(args.theme);
    const artifact = renderGraphvizArtifact(project.result, graph, theme);
    const dot = artifact.dot;
    if (format === "text") {
      await writeOutput(args.output, formatGraph(graph));
      process.stderr.write(renderFinishedLine(true, "diagram rendered successfully"));
      return;
    }
    if (format === "dot") {
      await writeOutput(args.output, dot);
      process.stderr.write(renderFinishedLine(true, "diagram rendered successfully"));
      return;
    }
    if (format === "json") {
      await writeOutput(args.output, JSON.stringify({ graph: graphWithFlowCounts(project.result, graph), ...artifact }, null, 2));
      process.stderr.write(renderFinishedLine(true, "diagram rendered successfully"));
      return;
    }
    const svg = await renderSvg(dot, artifact.icons);
    if (format === "svg") {
      await writeOutput(args.output, svg);
    } else if (format === "html") {
      await writeOutput(args.output, await createHtmlDiagramBundle({
        title: diagramTitle(args, graph),
        svg,
        theme,
        sourceIdentity: args.tab,
        scope: diagramScope(args, graph),
        analysis: project.result,
        queryScope: htmlQueryScope(args, graph),
      }));
    } else {
      await writeBinaryOutput(args.output, await renderPng(svg));
    }
    process.stderr.write(renderFinishedLine(true, "diagram rendered successfully"));
  } catch (error) {
    process.stderr.write(renderFinishedLine(false, error instanceof Error ? error.message : String(error)));
    process.exitCode = 1;
  }
}

function selectedRenderFlow(project: LoadedProject, args: ParsedArgs): import("@insight/language").LinkedFlow | undefined {
  const source = selectedSource(project, args.tab, false, undefined);
  if (source === undefined) return undefined;
  return project.result.flows.find((flow) => flow.sourceIdentity === source);
}

async function renderFlow(project: LoadedProject, args: ParsedArgs, flowId: string): Promise<void> {
  const conflicts = [
    ["--context", args.context],
    ["--view", args.view],
    ["--environment", args.environment],
    ["--query", args.queryFile],
  ].flatMap(([option, value]) => value === undefined ? [] : [option]);
  if (conflicts.length > 0) {
    throw new CliError(`Flow sources do not accept graph scope options: ${conflicts.join(", ")}`);
  }
  const format = renderFormat(args.format, "svg");
  if (format === "dot") {
    throw new CliError("DOT output is not supported for flow sequence diagrams; use text, json, svg, png, or html");
  }
  const diagram = flowSequenceDiagram(project.result, flowId);
  if (diagram === undefined) throw new CliError(`Flow '${flowId}' is not linked`, "FLOW_NOT_FOUND");
  if (format === "text") {
    await writeOutput(args.output, formatFlowSequence(diagram));
    return;
  }
  if (format === "json") {
    await writeOutput(args.output, `${JSON.stringify({
      schemaVersion: "flow-sequence-diagram.v1",
      diagram,
    }, null, 2)}\n`);
    return;
  }
  const theme = await resolveRenderTheme(args.theme);
  const renderer = await createFlowSequenceRenderer({ theme });
  const { svg } = await renderer.render({ diagram, renderId: `flow-${flowId}` });
  if (format === "svg") await writeOutput(args.output, svg);
  else if (format === "html") await writeOutput(args.output, await createHtmlDiagramBundle({
    title: diagram.title,
    svg,
    theme,
    kind: "flow-sequence",
    sourceIdentity: diagram.sourceIdentity,
    flowDiagrams: flowBundleDiagrams(project.result, [flowId]),
    activeFlowId: flowId,
  }));
  else await writeBinaryOutput(args.output, await renderPng(svg, 200, { fitToLimits: true }));
}

function formatFlowSequence(diagram: FlowSequenceDiagram): string {
  const lines = [
    ["flow", diagram.id, diagram.title, diagram.sourceIdentity].join("\t"),
    ...diagram.participants.map((participant) =>
      ["participant", participant.localId, participant.kind, participant.type, participant.label].join("\t")
    ),
    ...diagram.steps.map((step) => [
      "step",
      String(step.ordinal),
      step.source,
      step.authoredOperator,
      step.target,
      step.conformance,
      step.codeSymbol ?? "-",
      step.description ?? "-",
    ].join("\t")),
  ];
  return `${lines.join("\n")}\n`;
}

function flowScopeDescription(args: ParsedArgs): string {
  return [
    args.tab === undefined ? undefined : `source=${args.tab}`,
    args.context === undefined ? undefined : `context=${args.context}`,
    `view=${args.queryFile === undefined ? args.view ?? "c1" : `query:${args.queryFile}`}`,
    args.environment === undefined ? undefined : `environment=${args.environment}`,
  ].filter((value): value is string => value !== undefined).join(", ");
}

export async function runDiff(args: ParsedArgs): Promise<void> {
  const from = requiredOption(args.from, "--from");
  const to = requiredOption(args.to, "--to");
  const root = projectPath(args);
  const signal = new AbortController().signal;
  const repository = await openGitVersionedRepository(root, signal);
  if (repository === undefined) throw new CliError(`Project path is not inside a Git repository: ${root}`, "GIT");
  const [beforeRevision, afterRevision] = await Promise.all([
    repository.resolveRevision(from, signal),
    repository.resolveRevision(to, signal),
  ]);
  const parameters = await queryParameters(args);
  let diagnostics: import("@insight/language").LanguageDiagnostic[] = [];
  const scopeWarnings: import("@insight/language").LanguageDiagnostic[] = [];
  let semantic;
  try {
    semantic = await buildVersionedDiagramDiff({
      repository,
      beforeRevision,
      afterRevision,
      signal,
      buildRevision: (sources) => analyzeProjectSourcesAsync(repository.projectRoot, sources),
      validateRevision: (project, side) => {
        diagnostics.push(...project.diagnostics.map((diagnostic) => ({
          ...diagnostic,
          sourceName: `${side === "before" ? from : to}:${diagnostic.sourceName}`,
        })));
        if (hasErrors(project.diagnostics)) throw new Error(`The ${side} revision contains model errors`);
      },
      selectGraph: (project, side) => selectedRevisionGraph(
        project,
        args,
        parameters,
        side,
        side === "before" ? from : to,
        scopeWarnings,
      ),
    });
  } catch (cause) {
    if (diagnostics.length > 0 && hasErrors(diagnostics)) {
      process.stderr.write(formatDiagnostics(diagnostics));
      process.exitCode = 1;
      return;
    }
    throw cause;
  }
  if (hasErrors(diagnostics)) {
    process.stderr.write(formatDiagnostics(diagnostics));
    process.exitCode = 1;
    return;
  }
  const warnings = [
    ...diagnostics.filter((diagnostic) => diagnostic.level === "WARNING" || diagnostic.level === "NOTE"),
    ...scopeWarnings,
  ];
  if (warnings.length > 0) process.stderr.write(formatDiagnostics(warnings));
  const attributedDiff = await attributeVersionedDiagramDiff(repository, semantic, signal);
  const diff = semantic.diff;
  const theme = await resolveRenderTheme(args.theme);
  const artifact = renderDiagramDiffGraphvizArtifact(
    semantic.before.result,
    semantic.after.result,
    diff,
    theme,
  );
  const dot = artifact.dot;
  const format = renderFormat(args.format, "dot");
  if (format === "text") {
    await writeOutput(args.output, formatDiagramDiff(diff, beforeRevision, afterRevision));
  } else if (format === "dot") {
    await writeOutput(args.output, dot);
  } else if (format === "json") {
    await writeOutput(args.output, JSON.stringify({
      revisions: { from: beforeRevision, to: afterRevision },
      diff,
      attributedDiff,
      ...artifact,
    }, null, 2));
  } else {
    const svg = await renderSvg(dot, artifact.icons);
    if (format === "svg") await writeOutput(args.output, svg);
    else if (format === "html") await writeOutput(args.output, await createHtmlDiagramBundle({
      title: `Diagram diff ${beforeRevision}..${afterRevision}`,
      svg,
      theme,
      sourceIdentity: args.tab,
      scope: { from: beforeRevision, to: afterRevision, ...diagramScope(args, diff.graph) },
      flowDiagrams: flowBundleDiagramsFromResults(
        [semantic.after.result, semantic.before.result],
        visibleGraphFlowIds(diff.graph),
      ),
      analysis: semantic.after.result,
      queryScope: htmlQueryScope(args, diff.graph),
    }));
    else await writeBinaryOutput(args.output, await renderPng(svg));
  }
  process.stderr.write(renderFinishedLine(true, "diagram diff rendered successfully"));
}

async function selectedRevisionGraph(
  project: LoadedProject,
  args: ParsedArgs,
  parameters: Readonly<Record<string, QueryParameterValue>>,
  side: "before" | "after",
  revision: string,
  warnings: import("@insight/language").LanguageDiagnostic[],
): Promise<RenderGraph | undefined> {
  if (project.sources.length === 0) return undefined;
  if (args.tab !== undefined && !projectHasSource(project, args.tab)) {
    warnings.push({
      level: "WARNING",
      code: "DIFF_SOURCE_MISSING",
      sourceName: revision,
      line: 1,
      column: 1,
      message: `Source '${args.tab}' is absent from the ${side} revision; that side is compared as an empty graph`,
    });
    return undefined;
  }
  return selectedGraph(project, args, parameters);
}

function formatDiagramDiff(diff: DiagramDiff, from: string, to: string): string {
  const rows: string[][] = [
    ["from", from],
    ["to", to],
    ["context", `${diff.beforeContext} -> ${diff.afterContext}`],
  ];
  for (const category of ["elements", "edges", "groups"] as const) {
    const counts = diff.summary[category];
    rows.push([category, `added=${counts.added}\tremoved=${counts.removed}\tchanged=${counts.changed}\tunchanged=${counts.unchanged}`]);
  }
  for (const [id, entry] of Object.entries(diff.elements).sort(([left], [right]) => left.localeCompare(right))) {
    if (entry.status === "unchanged") continue;
    const element = entry.rendered;
    rows.push([
      "element",
      entry.status,
      id,
      element.type,
      element.attributes.name?.[0] ?? element.attributes.title?.[0] ?? element.localId,
    ]);
  }
  for (const entry of diff.edges) {
    if (entry.status === "unchanged") continue;
    const edge = entry.rendered;
    rows.push([
      "edge",
      entry.status,
      entry.key,
      `${edge.source} -> ${edge.target}`,
      edge.edge.attributes.technology?.[0] ?? "-",
    ]);
  }
  for (const [owner, entry] of Object.entries(diff.groups).sort(([left], [right]) => left.localeCompare(right))) {
    if (entry.status === "unchanged") continue;
    rows.push(["group", entry.status, owner, entry.rendered.elements.join(",")]);
  }
  return `${rows.map((row) => row.join("\t")).join("\n")}\n`;
}

export async function runQuery(args: ParsedArgs): Promise<void> {
  const project = await loadCliProject(args);
  if (hasErrors(project.diagnostics)) {
    process.stderr.write(formatDiagnostics(project.diagnostics));
    process.exitCode = 1;
    return;
  }
  const warnings = project.diagnostics.filter((diagnostic) => diagnostic.level === "WARNING" || diagnostic.level === "NOTE");
  if (warnings.length > 0) process.stderr.write(formatDiagnostics(warnings));
  let result: QueryResult;
  try {
    result = await selectedQuery(project, args, await queryParameters(args));
  } catch (cause) {
    if (cause instanceof AiqQueryError) {
      throw new CliError(cause.detail, cause.code, args.queryFile ?? "<built-in-query>", cause.range.line, cause.range.column);
    }
    throw cause;
  }
  const format = queryOutputFormat(args.format, "json");
  if (result.kind === "table") {
    await writeOutput(args.output, format === "json"
      ? JSON.stringify(result, null, 2)
      : format === "csv" ? formatQueryTableCsv(result) : formatQueryTableText(result));
    return;
  }
  if (format === "csv") throw new CliError("CSV output is supported only for RETURN TABLE queries");
  if (format === "json") {
    await writeOutput(args.output, JSON.stringify(result.graph, null, 2));
    return;
  }
  await writeOutput(args.output, formatGraph(result.graph));
}

async function queryParameters(args: ParsedArgs): Promise<Readonly<Record<string, QueryParameterValue>>> {
  const values: Record<string, QueryParameterValue> = {};
  if (args.parametersFile !== undefined) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(await readFile(path.resolve(args.parametersFile), "utf8"));
    } catch (error) {
      throw new CliError(`Cannot read query parameters '${args.parametersFile}': ${error instanceof Error ? error.message : String(error)}`);
    }
    if (!isPlainObject(parsed)) throw new CliError("--params must contain one JSON object");
    for (const [name, value] of Object.entries(parsed)) values[name] = queryParameterValue(name, value);
  }
  for (const assignment of args.parameters ?? []) {
    const separator = assignment.indexOf("=");
    if (separator <= 0) throw new CliError(`Invalid --param '${assignment}'; expected name=<JSON-value>`);
    const name = assignment.slice(0, separator);
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new CliError(`Invalid query parameter name '${name}'`);
    if (Object.hasOwn(values, name)) throw new CliError(`Query parameter '$${name}' was supplied more than once`);
    let parsed: unknown;
    try {
      parsed = JSON.parse(assignment.slice(separator + 1));
    } catch (error) {
      throw new CliError(`Invalid JSON value for query parameter '$${name}': ${error instanceof Error ? error.message : String(error)}`);
    }
    values[name] = queryParameterValue(name, parsed);
  }
  for (const reserved of ["context", "tab"]) {
    if (Object.hasOwn(values, reserved)) throw new CliError(`Query parameter '$${reserved}' is reserved for query scope`);
  }
  return values;
}

function queryParameterValue(name: string, value: unknown): QueryParameterValue {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (Array.isArray(value)) return value.map((item) => queryParameterValue(name, item));
  throw new CliError(`Query parameter '$${name}' must be null, boolean, finite number, string, or a list of those values`);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function runStructure(args: ParsedArgs): Promise<void> {
  const project = await loadCliProject(args);
  if (hasErrors(project.diagnostics)) {
    process.stderr.write(formatDiagnostics(project.diagnostics));
    process.exitCode = 1;
    return;
  }
  const structure = projectStructure(project.result, project.snapshot);
  const format = outputFormat(args.format, "text");
  if (format === "json") {
    await writeOutput(args.output, JSON.stringify(structure, null, 2));
    return;
  }
  await writeOutput(args.output, formatStructure(structure));
}

export async function runEnvironments(args: ParsedArgs): Promise<void> {
  const project = await loadCliProject(args);
  if (hasErrors(project.diagnostics)) {
    process.stderr.write(formatDiagnostics(project.diagnostics));
    process.exitCode = 1;
    return;
  }
  const source = args.tab === undefined
    ? undefined
    : selectedSource(project, args.tab, false, undefined);
  const declared = declaredDeploymentEnvironments(project.result);
  const declaredById = new Map(declared.map((environment) => [environment.id, environment]));
  const environments = source === undefined
    ? declared
    : discoverDeploymentEnvironments(project.result, { tab: source }).map((environment) => {
      const declaration = declaredById.get(environment.id);
      if (declaration === undefined) {
        throw new CliError(`Environment '${environment.id}' is relevant to '${source}' but has no environment declaration`);
      }
      const name = environment.name ?? declaration.name;
      return {
        id: environment.id,
        ...(name === undefined ? {} : { name }),
        source: declaration.source,
      };
    });
  const result: DeploymentEnvironmentList = {
    schemaVersion: "deployment-environments.v1",
    source: source ?? null,
    environments,
  };
  const format = outputFormat(args.format, "text");
  await writeOutput(args.output, format === "json"
    ? JSON.stringify(result, null, 2)
    : formatDeploymentEnvironments(result.environments));
}

export async function runIcons(args: ParsedArgs): Promise<void> {
  const query = args.iconQuery?.trim() ?? "";
  const icons = query.length === 0
    ? technologyIconCatalog()
    : searchTechnologyIcons(query, 100);
  const format = outputFormat(args.format, "text");
  await writeOutput(args.output, format === "json"
    ? JSON.stringify({
        schemaVersion: "technology-icon-catalog.v1",
        query: query.length === 0 ? null : query,
        icons,
      }, null, 2)
    : `${icons.map((icon) => `${icon.id}\t${icon.label}\t${icon.variant}`).join("\n")}${icons.length === 0 ? "" : "\n"}`);
}

export async function runQuickAction(args: ParsedArgs): Promise<void> {
  const action = args.quickAction;
  if (action === undefined) {
    throw new CliError("Usage: archinsight quick-action <drill-down|isolate|deployment|find-path|declaration> [project-dir] [options]");
  }
  validateQuickActionOptions(args);
  const project = await loadCliProject(args);
  if (hasErrors(project.diagnostics)) {
    process.stderr.write(formatDiagnostics(project.diagnostics));
    process.exitCode = 1;
    return;
  }
  const warnings = project.diagnostics.filter((diagnostic) => diagnostic.level === "WARNING" || diagnostic.level === "NOTE");
  if (warnings.length > 0) process.stderr.write(formatDiagnostics(warnings));
  const format = quickActionOutputFormat(args.format, "json");

  if (action === "declaration") {
    const metadata = quickActionElement(project.result, requiredOption(args.element, "--element"));
    if (metadata.declaration === undefined) throw new CliError(`Element '${metadata.canonicalElementId}' has no declaration`);
    const element = project.result.elements.find((candidate) => candidate.id === metadata.canonicalElementId);
    if (element === undefined) throw new CliError(`Element '${metadata.canonicalElementId}' is not part of the linked project`);
    await writeQuickActionGraph(args, format, project.result, {
      context: element.context,
      elements: { [element.id]: element },
      edges: [],
      groups: [],
      externalElements: [],
    }, {
      schemaVersion: "diagram-quick-action.v1",
      action,
      element: quickActionElementReference(metadata),
      declaration: metadata.declaration,
    });
    return;
  }

  if (action === "isolate") {
    const metadata = quickActionElement(project.result, requiredOption(args.element, "--element"));
    if (!metadata.isolateEligible) throw new CliError(`Isolation is unavailable for element '${metadata.canonicalElementId}'`);
    const graph = selectIsolatedElementGraph(
      project.result,
      metadata.elementId,
      await selectedBuiltinViewScope(project, args),
    );
    await writeQuickActionGraph(args, format, project.result, graph, {
      schemaVersion: "diagram-quick-action.v1",
      action,
      element: quickActionElementReference(metadata),
    });
    return;
  }

  if (action === "drill-down") {
    const metadata = quickActionElement(project.result, requiredOption(args.element, "--element"));
    if (!metadata.hasChildren) throw new CliError(`Element '${metadata.canonicalElementId}' has no deeper logical level`);
    const graph = selectElementDrillDown(project.result, metadata.canonicalElementId);
    await writeQuickActionGraph(args, format, project.result, graph, {
      schemaVersion: "diagram-quick-action.v1",
      action,
      element: quickActionElementReference(metadata),
    });
    return;
  }

  if (action === "deployment") {
    const metadata = quickActionElement(project.result, requiredOption(args.element, "--element"));
    if (!metadata.hasDeployment) throw new CliError(`No deployment is available for '${metadata.canonicalElementId}'`);
    const environment = quickActionDeploymentEnvironment(project.result, metadata, args.environment);
    const graph = selectDeploymentGraph(project.result, metadata.canonicalElementId, environment);
    await writeQuickActionGraph(args, format, project.result, graph, {
      schemaVersion: "diagram-quick-action.v1",
      action,
      element: quickActionElementReference(metadata),
      environment,
      focusElementIds: deploymentFocusElementIds(project.result, metadata.canonicalElementId, graph),
    });
    return;
  }

  const source = quickActionElement(project.result, requiredOption(args.from, "--from"));
  const target = quickActionElement(project.result, requiredOption(args.to, "--to"));
  if (!source.pathEligible) throw new CliError(`Find path is unavailable for source '${source.canonicalElementId}'`);
  if (!target.pathEligible) throw new CliError(`Find path is unavailable for target '${target.canonicalElementId}'`);
  if (source.canonicalElementId === target.canonicalElementId) {
    throw new CliError("Find path source and target must be different elements");
  }
  const scope = await selectedBuiltinViewScope(project, args);
  if (args.environment !== undefined) {
    validateFindPathSourceEnvironment(project.result, source, args.environment, scope?.view === "deployment-container");
  }
  const graph = selectPathGraph(
    project.result,
    source.canonicalElementId,
    target.canonicalElementId,
    scope,
    args.environment === undefined ? undefined : {
      sourceEnvironment: args.environment,
    },
  );
  await writeQuickActionGraph(args, format, project.result, graph, {
    schemaVersion: "diagram-quick-action.v1",
    action,
    source: quickActionElementReference(source),
    target: quickActionElementReference(target),
    pathFound: graph.edges.length > 0,
    ...(args.environment === undefined ? {} : { environment: args.environment }),
  });
}

function validateFindPathSourceEnvironment(
  result: Parameters<typeof diagramQuickActionMetadata>[0],
  source: DiagramElementQuickActionMetadata,
  requested: string,
  isD2: boolean,
): void {
  const environments = deploymentOccurrenceEnvironmentsForElement(result, source.canonicalElementId);
  if (environments.some((environment) => environment.id === requested)) return;
  if (environments.length === 0) {
    if (isD2) return;
    throw new CliError(`No deployment is available for '${source.canonicalElementId}'`);
  }
  throw new CliError(`Environment '${requested}' is not available for '${source.canonicalElementId}'. Available environments: ${quickActionEnvironmentList(environments)}`);
}

function validateQuickActionOptions(args: ParsedArgs): void {
  if (args.queryFile !== undefined) throw new CliError("Quick actions do not accept --query; use --view for an optional built-in scope");
  if ((args.parameters?.length ?? 0) > 0 || args.parametersFile !== undefined) {
    throw new CliError("Quick actions do not accept query parameters");
  }
  if (args.quickAction === "drill-down" || args.quickAction === "isolate" || args.quickAction === "declaration" || args.quickAction === "deployment") {
    if (args.from !== undefined || args.to !== undefined) throw new CliError(`Quick action '${args.quickAction}' does not accept --from or --to`);
  }
  if (args.quickAction === "find-path" && args.element !== undefined) {
    throw new CliError("Quick action 'find-path' does not accept --element; use --from and --to");
  }
  if (args.quickAction === "drill-down" || args.quickAction === "declaration" || args.quickAction === "deployment") {
    if (args.view !== undefined || args.tab !== undefined || args.context !== undefined) {
      throw new CliError(`Quick action '${args.quickAction}' does not accept --view, --source, or --context`);
    }
  }
  if ((args.quickAction === "drill-down" || args.quickAction === "declaration") && args.environment !== undefined) {
    throw new CliError(`Quick action '${args.quickAction}' does not accept --environment`);
  }
  if ((args.quickAction === "isolate" || args.quickAction === "find-path")
      && args.view === undefined && (args.tab !== undefined || args.context !== undefined)) {
    throw new CliError("Quick-action scope options --source and --context require --view");
  }
  if (args.quickAction === "find-path" && args.environment !== undefined
      && args.view !== undefined && args.view !== "deployment-container") {
    throw new CliError("Find path --environment may be combined only with --view deployment-container or with no --view");
  }
}

function requiredOption(value: string | undefined, option: string, command = "Quick action"): string {
  if (value === undefined) throw new CliError(`${command} requires ${option} <id>`);
  return value;
}

function quickActionElement(result: Parameters<typeof diagramQuickActionMetadata>[0], elementId: string): DiagramElementQuickActionMetadata {
  const metadata = diagramElementMetadata(diagramQuickActionMetadata(result), elementId);
  if (metadata === undefined) throw new CliError(`Element '${elementId}' is not part of the linked project`);
  return metadata;
}

function quickActionElementReference(metadata: DiagramElementQuickActionMetadata): { readonly id: string; readonly title: string } {
  return { id: metadata.canonicalElementId, title: metadata.title };
}

function quickActionDeploymentEnvironment(
  result: Parameters<typeof diagramQuickActionMetadata>[0],
  metadata: DiagramElementQuickActionMetadata,
  requested: string | undefined,
): string {
  const environments = deploymentEnvironmentsForElement(result, metadata.canonicalElementId);
  if (requested !== undefined) {
    if (environments.some((candidate) => candidate.id === requested)) return requested;
    throw new CliError(`Environment '${requested}' is not available for '${metadata.canonicalElementId}'. Available environments: ${quickActionEnvironmentList(environments)}`);
  }
  if (environments.length === 1) return environments[0]!.id;
  if (environments.length === 0) throw new CliError(`No deployment is available for '${metadata.canonicalElementId}'`);
  throw new CliError(`Quick action 'deployment' requires --environment. Available environments: ${quickActionEnvironmentList(environments)}`);
}

function quickActionEnvironmentList(environments: readonly { readonly id: string; readonly name?: string }[]): string {
  return environments.map((environment) => environment.name === undefined || environment.name === environment.id
    ? environment.id
    : `${environment.id} (${environment.name})`).join(", ") || "none";
}

async function writeQuickActionGraph(
  args: ParsedArgs,
  format: ReturnType<typeof quickActionOutputFormat>,
  project: Parameters<typeof renderGraphvizArtifact>[0],
  graph: RenderGraph,
  metadata: Readonly<Record<string, unknown>>,
): Promise<void> {
  if (format === "json") {
    await writeOutput(args.output, JSON.stringify({ ...metadata, graph }, null, 2));
    return;
  }
  if (format === "text") {
    const header = Object.entries(metadata)
      .filter(([key]) => key !== "schemaVersion")
      .map(([key, value]) => `${key}\t${typeof value === "object" ? JSON.stringify(value) : String(value)}`)
      .join("\n");
    await writeOutput(args.output, `${header}${header.length === 0 ? "" : "\n"}${formatGraph(graph)}`);
    return;
  }
  const theme = await resolveRenderTheme(args.theme);
  const artifact = renderGraphvizArtifact(project, graph, theme);
  const dot = artifact.dot;
  if (format === "dot") {
    await writeOutput(args.output, dot);
    return;
  }
  const svg = await renderSvg(dot, artifact.icons);
  if (format === "svg") {
    await writeOutput(args.output, svg);
    return;
  }
  if (format === "html") {
    await writeOutput(args.output, await createHtmlDiagramBundle({
      title: quickActionTitle(metadata),
      svg,
      theme,
      sourceIdentity: args.tab,
      scope: simpleScope(metadata),
      flowDiagrams: flowBundleDiagrams(project, visibleGraphFlowIds(graph)),
      analysis: project,
      queryScope: htmlQueryScope(args, graph),
    }));
    return;
  }
  await writeBinaryOutput(args.output, await renderPng(svg));
}

function diagramTitle(args: ParsedArgs, graph: RenderGraph): string {
  const source = args.tab === undefined ? graph.context : path.basename(args.tab);
  const view = args.queryFile === undefined ? args.view ?? "c1" : path.basename(args.queryFile);
  return `${source} · ${view}`;
}

function diagramScope(args: ParsedArgs, graph: RenderGraph): Readonly<Record<string, string | undefined>> {
  return {
    context: graph.context,
    source: args.tab,
    view: args.queryFile === undefined ? args.view ?? "c1" : undefined,
    query: args.queryFile,
    environment: args.environment,
  };
}

function htmlQueryScope(args: ParsedArgs, graph: RenderGraph): QueryScope {
  const view = args.queryFile === undefined ? resolveBuiltinView(args.view ?? "c1", true)?.id : undefined;
  return {
    ...(graph.context.length === 0 ? {} : { context: graph.context }),
    ...(args.tab === undefined ? {} : { tab: args.tab }),
    ...(view === undefined ? {} : { view }),
    ...(args.environment === undefined ? {} : { environment: args.environment }),
  };
}

function quickActionTitle(metadata: Readonly<Record<string, unknown>>): string {
  const action = typeof metadata.action === "string" ? metadata.action : "quick action";
  return `Archinsight · ${action}`;
}

function simpleScope(metadata: Readonly<Record<string, unknown>>): Readonly<Record<string, string | number | boolean | null>> {
  return Object.fromEntries(Object.entries(metadata).filter((entry): entry is [string, string | number | boolean | null] =>
    entry[0] !== "schemaVersion" && (entry[1] === null || ["string", "number", "boolean"].includes(typeof entry[1]))
  ));
}

function visibleGraphFlowIds(graph: RenderGraph): readonly string[] {
  return [...new Set(graph.edges.flatMap(({ flowParticipations = [] }) =>
    flowParticipations.map(({ flowId }) => flowId)
  ))].sort();
}

function flowBundleDiagrams(result: LinkProjectResult, seedFlowIds: readonly string[]): readonly FlowSequenceDiagram[] {
  return flowBundleDiagramsFromResults([result], seedFlowIds);
}

function flowBundleDiagramsFromResults(
  results: readonly LinkProjectResult[],
  seedFlowIds: readonly string[],
): readonly FlowSequenceDiagram[] {
  const owningResult = new Map<string, LinkProjectResult>();
  for (const result of results) {
    for (const flow of result.flows) if (!owningResult.has(flow.id)) owningResult.set(flow.id, result);
  }
  const included = new Map<string, FlowSequenceDiagram>();
  const pending = [...new Set(seedFlowIds)].sort();
  while (pending.length > 0) {
    const flowId = pending.shift()!;
    const result = owningResult.get(flowId);
    if (included.has(flowId) || result === undefined) continue;
    const diagram = flowSequenceDiagram(result, flowId);
    if (diagram === undefined) continue;
    included.set(flowId, diagram);
    for (const reference of flowReferenceIds(diagram.body ?? [])) {
      if (!included.has(reference) && owningResult.has(reference)) pending.push(reference);
    }
    pending.sort();
  }
  return [...included.values()].sort((left, right) => left.id.localeCompare(right.id));
}

function flowReferenceIds(body: readonly FlowSequenceBodyItem[]): readonly string[] {
  const result: string[] = [];
  const visit = (items: readonly FlowSequenceBodyItem[]): void => {
    for (const item of items) {
      if (item.kind === "reference") result.push(item.targetFlowId);
      if (item.kind === "group" || item.kind === "loop") visit(item.body);
      if (item.kind === "condition") for (const branch of item.branches) visit(branch.body);
    }
  };
  visit(body);
  return result;
}

async function createHtmlDiagramBundle(input: HtmlDiagramBundleInput): Promise<string> {
  const htmlBundle = await import("@archinsight/workbench/html-bundle");
  return htmlBundle.createHtmlDiagramBundle(input);
}

export async function runSkill(args: ParsedArgs): Promise<void> {
  if (args.skillAction !== "init") {
    throw new CliError("Usage: archinsight skill init [project-dir] [--target generic|codex|claude] [--out dir] [--force]");
  }
  const target = skillTarget(args.target);
  const [{ installSkillPackage }, { skillPackage }] = await Promise.all([
    import("./skill/skill-installer.js"),
    import("./skill/skill-package.js"),
  ]);
  process.stdout.write(await installSkillPackage(skillPackage(target), {
    projectRoot: projectPath(args),
    output: args.output,
    force: args.force,
  }));
}

interface DeploymentEnvironmentList {
  readonly schemaVersion: "deployment-environments.v1";
  readonly source: string | null;
  readonly environments: readonly DeploymentEnvironmentEntry[];
}
