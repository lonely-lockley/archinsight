import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import {
  BUILTIN_VIEW_DEFINITIONS,
  BUILTIN_VIEW_QUERIES,
  analyzeQuery,
  builtinViewDefinition,
  declaredDeploymentEnvironments as discoverDeclaredDeploymentEnvironments,
  discoverDeploymentEnvironments,
  executeQuery,
  ProjectAnalysisSession,
  restorePortableProjectAnalysis,
  selectGraph,
  TYPE_CAPABILITIES,
  type LanguageDiagnostic,
  type LanguageSnapshot,
  type LinkProjectResult,
  type ProjectSource,
  type QueryScope,
  type QueryParameterValue,
  type QueryResult,
  type RenderGraph,
} from "@insight/language";
import { createNodeParallelSourceParser } from "@insight/language/node-parallel-parser";
import { isIgnoredProjectSourceDirectory, normalizeProjectSourceIdentity } from "@archinsight/contracts";
import type { DiagramView, ParsedArgs } from "./cli-arguments.js";
import { CliError } from "./cli-error.js";
import { graphWithFlowCounts } from "./flow-edge-participation.js";
import {
  configuredAnalysisCacheDirectory,
  restoreProjectAnalysisCache,
  storeProjectAnalysisCache,
} from "./project-analysis-cache.js";
import { version } from "./version.js";

export interface LoadedProject {
  readonly root: string;
  readonly sources: readonly ProjectSource[];
  readonly snapshot: LanguageSnapshot;
  readonly result: LinkProjectResult;
  readonly diagnostics: readonly LanguageDiagnostic[];
}

export interface ProjectCacheOptions {
  readonly disabled?: boolean;
  readonly directory?: string;
}

const parallelSourceParser = createNodeParallelSourceParser({
  workerUrl: new URL("./project-source-parser-worker.js", import.meta.url),
});

export async function loadProject(input: string, cacheOptions: ProjectCacheOptions = {}): Promise<LoadedProject> {
  const readStarted = performance.now();
  const root = path.resolve(input);
  const loadedSources = await readSources(root);
  const sources = loadedSources.sources;
  traceCacheTiming("read-sources", performance.now() - readStarted);
  if (sources.length === 0) {
    throw new CliError(`No .ai sources found under '${input}'`);
  }
  const cacheDirectory = configuredAnalysisCacheDirectory(root, loadedSources.projectDirectory, cacheOptions);
  if (cacheDirectory !== undefined) {
    try {
      const cached = await restoreProjectAnalysisCache(cacheDirectory, root, version, sources);
      if (cached !== undefined) {
        for (const [phase, elapsed] of Object.entries(cached.timings)) traceCacheTiming(phase, elapsed);
        if (cached.exactSources) {
          const hydrateStarted = performance.now();
          const analysis = restorePortableProjectAnalysis(cached.analysis);
          traceCacheTiming("state-hydrate", performance.now() - hydrateStarted);
          traceCache("HIT");
          return loadedProject(root, sources, analysis);
        }
        const ast = cached.loadSession();
        for (const [phase, elapsed] of Object.entries(ast.timings)) traceCacheTiming(phase, elapsed);
        const hydrateStarted = performance.now();
        const session = ProjectAnalysisSession.restore(ast.analysis);
        traceCacheTiming("session-hydrate", performance.now() - hydrateStarted);
        const updateStarted = performance.now();
        const update = session.update(sources);
        traceCacheTiming("session-update", performance.now() - updateStarted);
        if (update.mode === "unchanged") throw new Error("Cached source hashes disagree with cached source contents");
        traceCache(update.mode.toUpperCase());
        if (update.mode !== "unchanged") {
          await saveCache(cacheDirectory, root, sources, session);
        }
        return loadedProject(root, sources, update);
      }
    } catch {
      traceCache("INVALID");
    }
  }
  traceCache("MISS");
  const session = await createProjectAnalysisSession(sources);
  const analysis = session.analysis();
  if (cacheDirectory !== undefined) {
    await saveCache(cacheDirectory, root, sources, session);
  }
  return loadedProject(root, sources, analysis);
}

export async function analyzeProjectSourcesAsync(
  root: string,
  sources: readonly ProjectSource[],
): Promise<LoadedProject> {
  const analysis = (await createProjectAnalysisSession(sources)).analysis();
  return loadedProject(root, sources, analysis);
}

export function analyzeProjectSources(root: string, sources: readonly ProjectSource[]): LoadedProject {
  const analysis = ProjectAnalysisSession.create(sources).analysis();
  return loadedProject(root, sources, analysis);
}

async function createProjectAnalysisSession(
  sources: readonly ProjectSource[],
): Promise<ProjectAnalysisSession> {
  try {
    return await ProjectAnalysisSession.createAsync(sources, parallelSourceParser);
  } catch {
    // Worker threads are a parsing optimization. A missing or unusable worker
    // must degrade to the in-process parser instead of disabling every command.
    return ProjectAnalysisSession.create(sources);
  }
}

function loadedProject(
  root: string,
  sources: readonly ProjectSource[],
  analysis: ReturnType<ProjectAnalysisSession["analysis"]>,
): LoadedProject {
  return {
    root: path.resolve(root),
    sources,
    snapshot: analysis.snapshotBuild.snapshot,
    result: analysis.result,
    diagnostics: analysis.diagnostics,
  };
}

async function saveCache(
  directory: string,
  root: string,
  sources: readonly ProjectSource[],
  session: ProjectAnalysisSession,
): Promise<void> {
  try {
    await storeProjectAnalysisCache(directory, root, version, sources, session.portableSnapshot());
  } catch {
    traceCache("WRITE_FAILED");
  }
}

function traceCache(status: string): void {
  if (process.env.ARCHINSIGHT_CACHE_TRACE === "1") {
    process.stderr.write(`CACHE\t${status}\n`);
  }
}

function traceCacheTiming(phase: string, elapsedMs: number): void {
  if (process.env.ARCHINSIGHT_CACHE_TRACE === "1") {
    process.stderr.write(`CACHE_TIMING\t${phase}\t${elapsedMs.toFixed(3)}\n`);
  }
}

export async function selectedGraph(
  project: LoadedProject,
  args: ParsedArgs,
  parameters: Readonly<Record<string, QueryParameterValue>> = {},
  flowProjection: "routes" | "interactions" = "interactions",
): Promise<RenderGraph> {
  const selected = await selectedQuerySource(project, args);
  return selectGraph(project.result, selected.scope, selected.query, {
    flowProjection,
    parameters,
    limits: {
      ...(args.maxExpansions === undefined ? {} : { maxExpansions: args.maxExpansions }),
      ...(args.maxRows === undefined ? {} : { maxRows: args.maxRows }),
      ...(args.maxValues === undefined ? {} : { maxValues: args.maxValues }),
      ...(args.maxOutputBytes === undefined ? {} : { maxOutputBytes: args.maxOutputBytes }),
      ...(args.timeoutMs === undefined ? {} : { timeoutMs: args.timeoutMs }),
    },
  });
}

export async function selectedBuiltinViewScope(
  project: LoadedProject,
  args: ParsedArgs,
): Promise<QueryScope | undefined> {
  if (args.view === undefined) return undefined;
  if (args.queryFile !== undefined) throw new CliError("Quick actions do not accept --query; use --view for an optional built-in scope");
  return (await selectedQuerySource(project, args)).scope;
}

export async function selectedQuery(
  project: LoadedProject,
  args: ParsedArgs,
  parameters: Readonly<Record<string, QueryParameterValue>>,
): Promise<QueryResult> {
  const selected = await selectedQuerySource(project, args);
  return executeQuery(project.result, selected.scope, selected.query, parameters, {
    flowProjection: "routes",
    graphOutput: (graph) => graphWithFlowCounts(project.result, graph),
    limits: {
      ...(args.maxExpansions === undefined ? {} : { maxExpansions: args.maxExpansions }),
      ...(args.maxRows === undefined ? {} : { maxRows: args.maxRows }),
      ...(args.maxValues === undefined ? {} : { maxValues: args.maxValues }),
      ...(args.maxOutputBytes === undefined ? {} : { maxOutputBytes: args.maxOutputBytes }),
      ...(args.timeoutMs === undefined ? {} : { timeoutMs: args.timeoutMs }),
    },
  });
}

async function selectedQuerySource(
  project: LoadedProject,
  args: ParsedArgs,
): Promise<{ readonly query: string; readonly scope: QueryScope }> {
  const view = args.queryFile === undefined ? args.view ?? "c1" : undefined;
  const query = args.queryFile === undefined
    ? BUILTIN_VIEW_QUERIES[view ?? "c1"]
    : await readQueryFile(project.root, args.queryFile);
  const queryAnalysis = analyzeQuery(query);
  const sourceRequired = (view !== undefined && builtinViewDefinition(view).sourceRequired) || queryAnalysis.requiresSource;
  const tab = selectedSource(project, args.tab, sourceRequired, view);
  const contextRequired = (view !== undefined && builtinViewDefinition(view).contextRequired) || queryAnalysis.requiresContext;
  const context = selectedContext(project, args.context, tab, contextRequired, view);
  const environment = deploymentEnvironmentOption(project, args, tab, view);
  const scope: QueryScope = {
    ...(context === undefined ? {} : { context }),
    ...(tab === undefined ? {} : { tab }),
    ...(view === undefined ? {} : { view }),
    ...(environment === undefined ? {} : { environment }),
  };
  return { query, scope };
}

function deploymentEnvironmentOption(
  project: LoadedProject,
  args: ParsedArgs,
  tab: string | undefined,
  view: DiagramView | undefined,
): string | undefined {
  const definition = view === undefined ? undefined : builtinViewDefinition(view);
  if (definition?.environment !== "single-relevant") {
    if (args.environment !== undefined) {
      const supported = BUILTIN_VIEW_DEFINITIONS
        .filter((candidate) => candidate.environment === "single-relevant")
        .map((candidate) => `'${candidate.id}'`)
        .join(", ");
      throw new CliError(`Option '--environment' is supported only by the ${supported} view`);
    }
    return undefined;
  }
  if (tab === undefined) {
    throw new CliError(`View '${definition.id}' requires --source`);
  }
  const environments = discoverDeploymentEnvironments(project.result, { tab });
  if (args.environment !== undefined) {
    if (!environments.some((candidate) => candidate.id === args.environment)) {
      throw new CliError(`Environment '${args.environment}' is not relevant to '${tab}'. Available environments: ${environmentList(environments)}`);
    }
    return args.environment;
  }
  if (environments.length === 1) {
    return environments[0]!.id;
  }
  if (environments.length === 0) {
    throw new CliError(`No deployment environments are relevant to '${tab}'`);
  }
  throw new CliError(`View '${definition.id}' requires --environment. Available environments: ${environmentList(environments)}`);
}

function environmentList(environments: readonly { readonly id: string; readonly name?: string }[]): string {
  return environments.map((environment) =>
    environment.name === undefined || environment.name === environment.id
      ? environment.id
      : `${environment.id} (${environment.name})`
  ).join(", ") || "none";
}

export function declaredDeploymentEnvironments(result: LinkProjectResult): readonly DeploymentEnvironmentEntry[] {
  return discoverDeclaredDeploymentEnvironments(result).map((environment) => ({
    id: environment.id,
    ...(environment.name === undefined ? {} : { name: environment.name }),
    source: environment.sourceIdentity,
  }));
}

export function formatDeploymentEnvironments(environments: readonly DeploymentEnvironmentEntry[]): string {
  if (environments.length === 0) {
    return "";
  }
  return `${environments.map((environment) =>
    `${environment.id}\t${environment.name ?? ""}\t${environment.source}`
  ).join("\n")}\n`;
}

async function readQueryFile(projectRoot: string, queryFile: string): Promise<string> {
  const file = path.isAbsolute(queryFile) ? queryFile : path.resolve(projectRoot, queryFile);
  return readFile(file, "utf8");
}

export function projectPath(args: ParsedArgs): string {
  return args.input ?? ".";
}

export function projectHasSource(project: LoadedProject, source: string): boolean {
  const normalized = normalizeSourceName(project.root, source);
  return project.sources.some((item) => item.sourceName === normalized);
}

export function selectedSource(
  project: LoadedProject,
  source: string | undefined,
  required: boolean,
  view: DiagramView | undefined,
): string | undefined {
  if (source === undefined && project.sources.length === 1) {
    return project.sources[0]!.sourceName;
  }
  if (source === undefined) {
    if (required) {
      const subject = view === undefined ? "This query" : `View '${view}'`;
      throw new CliError(`${subject} requires --source because it is scoped to a model file`);
    }
    return undefined;
  }
  const normalized = normalizeSourceName(project.root, source);
  if (project.sources.some((item) => item.sourceName === normalized)) {
    return normalized;
  }
  throw new CliError(`Source '${source}' is not part of project '${project.root}'`);
}

function selectedContext(
  project: LoadedProject,
  explicitContext: string | undefined,
  source: string | undefined,
  required: boolean,
  view: DiagramView | undefined,
): string | undefined {
  const sourceContext = source === undefined
    ? undefined
    : project.result.contexts.find((context) => context.sourceIdentity === source);
  if (sourceContext?.synthetic === true && required) {
    throw new CliError(`Source '${source}' contains definitions and does not declare a renderable context or environment`);
  }
  if (view !== undefined && builtinViewDefinition(view).boundary?.scope === "context"
      && sourceContext !== undefined && !hasContextCapability(sourceContext, TYPE_CAPABILITIES.logicalContext)) {
    throw new CliError(`Source '${source}' does not declare a logical context for the C1 view`);
  }

  const available = availableContextIds(project, view);
  if (explicitContext !== undefined && !available.includes(explicitContext)) {
    throw new CliError(`Context '${explicitContext}' is not declared. Available contexts: ${available.join(", ") || "none"}`);
  }
  if (explicitContext !== undefined && sourceContext?.synthetic !== true
      && sourceContext !== undefined && sourceContext.id !== explicitContext) {
    throw new CliError(`Context '${explicitContext}' conflicts with source '${source}', which declares context '${sourceContext.id}'`);
  }
  if (explicitContext !== undefined) {
    return explicitContext;
  }
  if (sourceContext?.synthetic !== true && sourceContext !== undefined) {
    return sourceContext.id;
  }
  if (!required) {
    return undefined;
  }
  if (available.length === 1) {
    return available[0];
  }
  throw new CliError(`Cannot infer context. Pass --source or --context. Available contexts: ${available.join(", ") || "none"}`);
}

function availableContextIds(project: LoadedProject, view: DiagramView | undefined): string[] {
  return [...new Set(project.result.contexts
    .filter((context) => context.synthetic !== true
      && (view === undefined || builtinViewDefinition(view).boundary?.scope !== "context"
        || hasContextCapability(context, TYPE_CAPABILITIES.logicalContext)))
    .map((context) => context.id))].sort();
}

function hasContextCapability(
  context: { readonly capabilities?: readonly string[] },
  capability: string,
): boolean {
  return context.capabilities?.includes(capability) === true;
}

function normalizeSourceName(root: string, source: string): string {
  const value = path.isAbsolute(source) ? path.relative(root, source) : source;
  return normalizeProjectSourceIdentity(value);
}

async function readSources(root: string): Promise<{
  readonly sources: readonly ProjectSource[];
  readonly projectDirectory: string;
}> {
  const info = await stat(root);
  if (info.isFile()) {
    return {
      sources: [{
        sourceName: path.basename(root),
        source: await readFile(root, "utf8"),
      }],
      projectDirectory: path.dirname(root),
    };
  }
  if (!info.isDirectory()) {
    throw new CliError(`Path is not a file or directory: ${root}`);
  }
  const files = await sourceFiles(root);
  return {
    sources: await Promise.all(files.map(async (file) => ({
      sourceName: path.relative(root, file).split(path.sep).join("/"),
      source: await readFile(file, "utf8"),
    }))),
    projectDirectory: root,
  };
}

async function sourceFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const result: string[] = [];
  for (const entry of entries) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (isIgnoredProjectSourceDirectory(entry.name)) {
        continue;
      }
      result.push(...await sourceFiles(entryPath));
    } else if (entry.isFile() && entry.name.endsWith(".ai")) {
      result.push(entryPath);
    }
  }
  return result.sort((left, right) => left.localeCompare(right));
}

export interface DeploymentEnvironmentEntry {
  readonly id: string;
  readonly name?: string;
  readonly source: string;
}
