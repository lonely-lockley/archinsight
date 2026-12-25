export { CompletionEngine } from "./completion-engine.js";
export { completeAiq } from "./aiq-completion.js";
export type { AiqCompletionItem, AiqCompletionKind, AiqCompletionRequest, AiqCompletionResult } from "./aiq-completion.js";
export {
  BUILTIN_VIEW_DEFINITIONS,
  BUILTIN_VIEW_IDS,
  BUILTIN_VIEW_QUERIES,
  builtinViewDefinition,
  builtinViewHasStage,
  isBuiltinDiagramView,
  queryViewPipeline,
  resolveBuiltinView,
} from "./builtin-views.js";
export {
  AntlrInsightSyntaxProvider,
  createParsedInsightFile,
  createSyntaxContext,
} from "./antlr-adapter.js";
export {
  createGeneratedInsightSyntaxProvider,
  parseWithGeneratedInsightParser,
} from "./generated-provider.js";
export {
  ParsedSyntaxModel,
  childrenOf,
  descendantsByRule,
  directChildrenByRule,
  directTerminalTokens,
  firstChildByRule,
  firstDescendantByRule,
  firstTokenByName,
  firstTokenTextByName,
  hydrateParsedSource,
  parseInsightSource,
  portableParsedSource,
  ruleName,
  sourceLocationOf,
  sourceRangeOf,
  startToken,
  stopToken,
  terminalSymbol,
  textOf,
  tokenizeInsightSource,
  tokenColumn,
  tokenIndex,
  tokenLine,
  tokenName,
  tokenStart,
  tokenStop,
  tokenText,
  tokenType,
} from "./parser-facade.js";
export {
  buildLanguageSnapshotResultFromParsedSources,
  buildLanguageSnapshotResultFromSources,
  buildLanguageSnapshotFromSources,
  buildLanguageSnapshotFromCore,
  buildLanguageSnapshotFromCoreSources,
  coreLanguageSnapshot,
  mergeLanguageSnapshots,
  validateLanguageSnapshot,
  type LanguageSnapshotSource,
} from "./core-snapshot.js";
export { coreSource, coreSources } from "./generated/core-source.js";
export {
  initialInsightLineLexerState,
  tokenizeInsightLine,
} from "./lexer-tokenizer.js";
export {
  insightSemanticTokenModifiers,
  insightSemanticTokenTypes,
  semanticHighlightInsight,
} from "./semantic-highlighting.js";
export { lineContextAt } from "./line-context.js";
export { elementCompletionDocumentation } from "./completion-documentation.js";
export { InsightLanguageService } from "./language-service.js";
export { linkProject } from "./project-linker.js";
export { ProjectLinkerState } from "./project-linker-state.js";
export { ProjectAnalysisSession, restorePortableProjectAnalysis } from "./project-analysis-session.js";
export type {
  PortableLinkProjectResult,
  PortableProjectAnalysisState,
  PortableProjectAnalysisSession,
  ProjectSourceBatchParser,
} from "./project-analysis-session.js";
export type { ProjectLinkerProfiler } from "./project-linker-profiler.js";
export {
  CORE_EDGE_IMPLEMENTATION,
  CORE_ELEMENT_IMPLEMENTATION,
  ImmutableOperatorImplementationRegistry,
  coreOperatorImplementationRegistry,
  createOperatorImplementationRegistry,
} from "./operator-implementation-registry.js";
export {
  completionDeploymentEnvironments,
  buildProjectStructure,
  buildTypeHierarchy,
  filterProjectStructure,
  filterTypeHierarchy,
} from "./project-structure.js";
export {
  DEFAULT_QUERY,
  DEFAULT_QUERY_EXECUTION_LIMITS,
  declaredDeploymentEnvironments,
  discoverDeploymentEnvironments,
  executeQuery,
  selectGraph,
  selectGraphs,
} from "./query-engine.js";
export type {
  QueryCell,
  QueryColumn,
  QueryExecutionLimits,
  QueryExecutionOptions,
  QueryParameterValue,
  QueryResult,
  QueryResultMetadata,
  QueryTableResult,
} from "./query-engine.js";
export { analyzeQuery, parseQuery, queryVariableOccurrences } from "./query-syntax.js";
export { formatQueryTableCsv, formatQueryTableText, queryCellText } from "./query-result-format.js";
export { AIQ_FUNCTIONS, aiqFunction } from "./query-function-catalog.js";
export type { AiqFunctionDefinition, AiqFunctionKind } from "./query-function-catalog.js";
export type {
  AiqDiagnostic,
  AnalyzeQueryOptions,
  ParsedGraphQuery,
  ParsedQuery,
  ParsedTableQuery,
  QueryAnalysis,
  QuerySourceRange,
  QueryVariableOccurrence,
} from "./query-syntax.js";
export { AiqQueryError } from "./query-syntax.js";
export {
  renderDiagramDiffGraphviz,
  renderDiagramDiffGraphvizArtifact,
  renderGraphviz,
  renderGraphvizArtifact,
  type GraphvizArtifact,
  type GraphvizIconPlacement,
  type RenderTheme,
} from "./graphviz-renderer.js";
export { diffRenderGraphs, selectIsolatedDiagramDiff } from "./diagram-diff.js";
export type {
  DiagramDiff,
  DiagramDiffCategory,
  DiagramDiffCounts,
  DiagramDiffEntry,
  DiagramDiffOrigin,
  DiagramDiffStatus,
  DiagramEdgeDiff,
} from "./diagram-diff.js";
export { parseRenderIdentity, renderIdentity } from "./render-identity.js";
export type { RenderIdentity, RenderIdentityKind } from "./render-identity.js";
export {
  diagramOccurrenceId,
  parseDiagramOccurrenceId,
  replaceDiagramOccurrenceCanonical,
} from "./occurrence-identity.js";
export type { DiagramOccurrenceIdentity } from "./occurrence-identity.js";
export { projectFlowsOntoRenderGraph, renderedEdgeFlowParticipations, type FlowProjectionOptions } from "./flow-projection.js";
export { flowIndex, type FlowStep } from "./flow-deployment-index.js";
export {
  flowInfrastructureImpactMetadata,
  flowInfrastructureImpacts,
  type FlowInfrastructureImpact,
  type FlowInfrastructureImpactMetadata,
} from "./flow-infrastructure-impact.js";
export { flowSequenceDiagram, flowSequenceDiagrams } from "./graphviz-renderer.js";
export {
  type FlowSequenceDiagram,
  type FlowSequenceBodyItem,
  type FlowSequenceGroup,
  type FlowSequenceLoop,
  type FlowSequenceCondition,
  type FlowSequenceConditionBranch,
  type FlowSequenceReference,
  type FlowSequenceParticipantCard,
  type FlowSequenceParticipantTheme,
  type FlowSequenceParticipant,
  type FlowSequenceStep,
} from "./flow-sequence.js";
export {
  flowClassToken,
  flowStepClassToken,
  parseFlowClassToken,
  parseFlowStepClassToken,
  type FlowTraversalDirection,
} from "./flow-render-identity.js";
export {
  canonicalDiagramElementId,
  deploymentEnvironmentsForElement,
  deploymentOccurrenceEnvironmentsForElement,
  deploymentFocusElementIds,
  diagramElementOccurrenceEnvironment,
  diagramElementMetadata,
  diagramQuickActionMetadata,
  selectDeploymentGraph,
  selectElementDrillDown,
  selectIsolatedRenderGraph,
  selectIsolatedElementGraph,
  selectPathGraph,
} from "./diagram-quick-actions.js";
export type {
  DiagramElementQuickActionMetadata,
  DiagramQuickActionMetadata,
  PathEndpointEnvironments,
} from "./diagram-quick-actions.js";
export { IndexedGraph, RELATION_KINDS } from "./indexed-graph.js";
export type { IndexedGraphSnapshot } from "./indexed-graph.js";
export {
  isSyntheticLinkedLocalId,
  parseSyntheticLinkedLocalId,
  syntheticLinkedLocalId,
} from "./linked-identity.js";
export type { SyntheticLinkedIdentity } from "./linked-identity.js";
export { CONTEXT, EDGE, NOTHING, TypeSystem } from "./type-system.js";
export {
  ATTRIBUTE_CAPABILITIES,
  OPERATOR_CAPABILITIES,
  TYPE_CAPABILITIES,
} from "./semantic-capabilities.js";
export type {
  ProjectAnalysis,
  ProjectAnalysisUpdate,
  ProjectAnalysisUpdateMode,
} from "./project-analysis-session.js";
export type {
  BuiltinDiagramView,
  BuiltinViewAlias,
  BuiltinViewDefinition,
  BuiltinViewEnvironmentPolicy,
  BuiltinViewLifecycle,
  BuiltinViewStage,
  QueryViewPipelineDefinition,
  ViewBoundaryDefinition,
  ViewBoundaryScope,
} from "./builtin-views.js";
export type {
  AntlrAdapterInput,
  AntlrParseFunction,
} from "./antlr-adapter.js";
export type {
  AntlrParseFailureLike,
  AntlrParseTreeLike,
  AntlrSyntaxErrorLike,
  AntlrTokenLike,
  InsightTokenization,
  ParsedSource,
  ParsedSourceRole,
  ParseInsightSourceRequest,
  PortableAntlrToken,
  PortableParsedSource,
  PortableParseTree,
  SourceAnalysisMetadata,
  SourceRange,
  TokenNameResolver,
} from "./parser-facade.js";
export type {
  InsightLineLexerState,
  InsightLineToken,
  InsightLineTokenization,
} from "./lexer-tokenizer.js";
export type {
  InsightSemanticToken,
  InsightSemanticTokenModifier,
  InsightSemanticTokenType,
} from "./semantic-highlighting.js";
export type {
  InsightLanguageServiceOptions,
  ServiceCompletionRequest,
  ServiceLinkRequest,
  ServiceRenderRequest,
  ServiceRenderResult,
} from "./language-service.js";
export type {
  AttributeDefinition,
  CompletionItem,
  CompletionKind,
  CompletionConstructorDocumentation,
  CompletionDocumentation,
  CompletionRequest,
  CompletionResult,
  CompletionScope,
  CompletionTypeDocumentation,
  ContextualIdentifier,
  ConstructorDefinition,
  DuplicateLinkedEdgeGroup,
  FlowEdgeParticipation,
  FlowDeploymentParticipation,
  FlowInfrastructureExposure,
  FlowInfrastructureExposureKind,
  FlowInteractionRealization,
  DeclaredDeploymentEnvironment,
  DeploymentEnvironment,
  ElementFrame,
  EnumDefinition,
  FileContext,
  InsightSyntaxProvider,
  IsolateRenderGraphLayout,
  LanguageBuildResult,
  LanguageDiagnostic,
  LanguageSnapshot,
  LinkedAnnotation,
  LinkedContext,
  LinkedDeploymentUse,
  LinkedEdge,
  LinkedEdgeId,
  LinkedElement,
  LinkedFlow,
  LinkedFlowBodyItem,
  LinkedFlowCondition,
  LinkedFlowConditionBranch,
  LinkedFlowGroup,
  LinkedFlowInteraction,
  LinkedFlowInteractionId,
  LinkedFlowInteractionItem,
  LinkedFlowLoop,
  LinkedFlowParticipant,
  LinkedFlowReference,
  LinkedImport,
  LinkProjectRequest,
  LinkProjectResult,
  ListFrame,
  OperatorDefinition,
  OperatorImplementationApiVersion,
  OperatorImplementationRegistry,
  OperatorImplementationV1,
  OperatorInvocationInputV1,
  OperatorInvocationResultV1,
  ParsedInsightFile,
  PresentationDefinition,
  ProjectSource,
  ProjectionDeploymentQualifier,
  ProjectionRuleDefinition,
  ProjectionSection,
  ProjectionTermDefinition,
  ProjectionTermKind,
  QueryScope,
  FlowRenderParticipation,
  RenderGraph,
  RenderGraphEdge,
  RenderGraphGroup,
  RenderGraphLayout,
  ResolvedPresentation,
  SourceLocation,
  SyntaxContext,
  TokenInfo,
  TypeDefinition,
  VisibleIdentifier,
} from "./contracts.js";
export type {
  ContextGraphNode,
  ContextNodeId,
  ElementGraphNode,
  GraphNode,
  GraphNodeId,
  GraphRelation,
  GraphUpdateImpact,
  RelationId,
  RelationKind,
  SourceContribution,
  SourceGraphNode,
  SourceNodeId,
  TypeGraphNode,
  TypeNodeId,
} from "./indexed-graph.js";
export type {
  ProjectLinkerStateUpdate,
  ProjectSourceReplacement,
} from "./project-linker-state.js";
export type {
  ProjectStructure,
  ProjectStructureDeclaration,
  ProjectStructureLocation,
  TypeHierarchyNode,
  TypeHierarchyVisibility,
} from "./project-structure.js";
