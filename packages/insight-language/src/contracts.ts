export type CompletionKind =
  | "KEYWORD"
  | "TYPE"
  | "CONSTRUCTOR"
  | "OPERATOR"
  | "ATTRIBUTE"
  | "IDENTIFIER"
  | "ENUM_VALUE"
  | "ANNOTATION"
  | "NEWLINE";

export interface CompletionConstructorDocumentation {
  readonly spelling: string;
  readonly ownerType: string;
}

export interface CompletionTypeDocumentation {
  readonly abstract: boolean;
  readonly baseType?: string;
  readonly constructors: readonly CompletionConstructorDocumentation[];
}

export interface CompletionDocumentation {
  readonly header?: string;
  readonly subtitle?: string;
  readonly body?: string;
  readonly type?: CompletionTypeDocumentation;
}

import type { IndexedGraph } from "./indexed-graph.js";
import type { BuiltinDiagramView, QueryViewPipelineDefinition } from "./builtin-views.js";

export type LinkedEdgeId = string;
export type LinkedFlowInteractionId = string;

export interface CompletionItem {
  readonly label: string;
  readonly insertText: string;
  readonly kind: CompletionKind;
  readonly typeName?: string;
  readonly imported?: boolean;
  readonly documentation?: CompletionDocumentation;
  readonly iconId?: string;
}

export interface CompletionResult {
  readonly items: readonly CompletionItem[];
  readonly expectedTokens: ReadonlySet<string>;
  readonly ruleStack: readonly string[];
  readonly replacementStartOffset: number;
  readonly replacementEndOffset: number;
  readonly isIncomplete?: boolean;
}

export interface TokenInfo {
  readonly type: string;
  readonly text: string;
  readonly index?: number;
}

export interface SyntaxContext {
  readonly expectedTokenNames: ReadonlySet<string>;
  readonly ruleStack: readonly string[];
  readonly previousToken?: TokenInfo;
  readonly previousPreviousToken?: TokenInfo;
  readonly lineBreakIndentDelta?: number;
  readonly activeAssignmentName?: string;
  readonly activePresentationName?: string;
  readonly activeExtensionConstructor?: string;
  readonly activeDefinitionTypeName?: string;
}

export interface AttributeDefinition {
  readonly name: string;
  readonly type: string;
  readonly listElementType?: string;
  readonly required?: boolean;
  readonly list?: boolean;
  readonly capabilities?: readonly string[];
}

export type ProjectionTermKind = "from" | "to" | "this" | "attribute" | "slot";
export type ProjectionSection = "projection" | "outbound" | "transit" | "inbound";

export interface ProjectionDeploymentQualifier {
  readonly environment: string;
  readonly deployment?: string;
  readonly source?: SourceLocation;
}

export interface ProjectionTermDefinition {
  readonly kind: ProjectionTermKind;
  readonly value: string;
  /** Internal occurrence side inferred from the endpoint; not Insight syntax. */
  readonly placement: "source" | "target";
  readonly deployment?: ProjectionDeploymentQualifier;
  readonly ownerAttribute?: string;
  readonly source?: SourceLocation;
}

export interface ProjectionRuleDefinition {
  readonly section: ProjectionSection;
  readonly source: ProjectionTermDefinition;
  readonly operator: string;
  readonly operatorSource?: SourceLocation;
  readonly target: ProjectionTermDefinition;
  readonly attributes?: Readonly<Record<string, readonly string[]>>;
}

export interface TypeDefinition {
  readonly name: string;
  readonly baseType?: string;
  readonly abstract?: boolean;
  readonly attributes?: readonly AttributeDefinition[];
  readonly declaration?: SourceLocation;
  readonly capabilities?: readonly string[];
}

export interface ConstructorDefinition {
  readonly spelling: string;
  readonly ownerType: string;
  readonly defaults?: Readonly<Record<string, string>>;
  readonly source?: SourceLocation;
}

export interface OperatorDefinition {
  readonly spelling: string;
  readonly ownerType: string;
  readonly leftType?: string;
  readonly targetType: string;
  readonly implementation?: string;
  readonly defaults?: Readonly<Record<string, string>>;
  readonly source?: SourceLocation;
  readonly capabilities?: readonly string[];
}

export interface EnumDefinition {
  readonly type: string;
  readonly values: readonly string[];
}

export interface SourceLocation {
  readonly sourceName: string;
  readonly line: number;
  readonly column: number;
  readonly endLine?: number;
  readonly endColumn?: number;
}

export interface PresentationDefinition {
  readonly name: string;
  readonly assignments?: Readonly<Record<string, string>>;
  readonly sections?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  readonly source?: SourceLocation;
  readonly assignmentPositions?: Readonly<Record<string, SourceLocation>>;
  readonly assignmentValuePositions?: Readonly<Record<string, SourceLocation>>;
  readonly sectionPositions?: Readonly<Record<string, SourceLocation>>;
  readonly sectionPropertyPositions?: Readonly<Record<string, Readonly<Record<string, SourceLocation>>>>;
}

export interface LanguageSnapshot {
  readonly schemaVersion: string;
  readonly types: readonly TypeDefinition[];
  readonly constructors: readonly ConstructorDefinition[];
  readonly operators: readonly OperatorDefinition[];
  readonly enums: readonly EnumDefinition[];
  readonly presentations?: readonly PresentationDefinition[];
  readonly presentationExtensions?: readonly PresentationDefinition[];
}

export interface LanguageDiagnostic {
  readonly level?: "ERROR" | "WARNING" | "NOTE";
  readonly code: string;
  readonly message: string;
  readonly sourceName: string;
  readonly line: number;
  readonly column: number;
  readonly endLine?: number;
  readonly endColumn?: number;
}

export interface LanguageBuildResult {
  readonly snapshot: LanguageSnapshot;
  readonly diagnostics: readonly LanguageDiagnostic[];
}

export interface ProjectSource {
  readonly sourceName: string;
  readonly source: string;
}

export interface LinkProjectRequest {
  readonly snapshot: LanguageSnapshot;
  readonly sources: readonly ProjectSource[];
  readonly operatorImplementations?: OperatorImplementationRegistry;
}

export interface LinkedContext {
  readonly id: string;
  readonly type: string;
  readonly sourceIdentity: string;
  readonly synthetic?: boolean;
  readonly declaration?: SourceLocation;
  readonly capabilities?: readonly string[];
  readonly attributes: Readonly<Record<string, readonly string[]>>;
}

export interface LinkedElement {
  readonly sharedInfrastructureOwners?: readonly string[];
  readonly deploymentUseNames?: readonly string[];
  readonly deploymentUses?: readonly LinkedDeploymentUse[];
  readonly id: string;
  readonly context: string;
  readonly localId: string;
  readonly type: string;
  readonly constructor: string;
  readonly sourceIdentity: string;
  readonly declaration?: SourceLocation;
  readonly anonymous?: boolean;
  readonly synthetic?: boolean;
  readonly cloneOf?: string;
  readonly binding?: string;
  readonly bindingOwner?: string;
  readonly infrastructureEnvironment?: string;
  readonly parent?: string;
  readonly baseTypes: readonly string[];
  readonly capabilities?: readonly string[];
  readonly attributes: Readonly<Record<string, readonly string[]>>;
  readonly semanticAttributes?: Readonly<Record<string, readonly string[]>>;
  readonly semanticAttributeNames?: Readonly<Record<string, string>>;
  readonly deployed?: boolean;
  readonly listAttributes?: readonly string[];
  readonly referenceAttributes?: readonly string[];
  readonly note?: string;
  readonly noteSource?: SourceLocation;
  readonly annotations?: readonly LinkedAnnotation[];
}

export interface LinkedDeploymentUse {
  readonly names: readonly string[];
  readonly infrastructureId: string;
  readonly deploymentId?: string;
  readonly environment?: string;
}

export interface LinkedImport {
  readonly sourceIdentity: string;
  readonly alias: string;
  readonly importedId: string;
  readonly sourceContext: string;
  readonly target: string;
  readonly declaration?: SourceLocation;
}

export interface LinkedFlowParticipant {
  readonly id: string;
  readonly localId: string;
  readonly kind: "imported" | "local" | "deployment-use";
  readonly elementId?: string;
  readonly deploymentUse?: {
    readonly ownerElementId: string;
    readonly selector: string;
    readonly selectorDeclaration?: SourceLocation;
  };
  readonly type: string;
  readonly constructor: string;
  readonly sourceIdentity: string;
  readonly declaration?: SourceLocation;
  readonly attributes: Readonly<Record<string, readonly string[]>>;
}

export interface LinkedFlowInteraction {
  readonly id: LinkedFlowInteractionId;
  readonly ordinal: number;
  readonly left: string;
  readonly right: string;
  readonly authoredLeft: string;
  readonly authoredRight: string;
  readonly logicalSource: string;
  readonly logicalTarget: string;
  readonly traversalSource: string;
  readonly traversalTarget: string;
  readonly type: string;
  readonly operator: string;
  readonly authoredOperator: string;
  readonly traversalDirection: "forward" | "reverse";
  readonly sourceIdentity: string;
  readonly declaration?: SourceLocation;
  readonly attributes: Readonly<Record<string, readonly string[]>>;
  readonly matchedEdgeIds: readonly LinkedEdgeId[];
  readonly conformance: "matched" | "missing" | "ambiguous" | "local" | "deployment" | "unresolved";
}

export type LinkedFlowBodyItem =
  | LinkedFlowInteractionItem
  | LinkedFlowGroup
  | LinkedFlowLoop
  | LinkedFlowCondition
  | LinkedFlowReference;

export interface LinkedFlowInteractionItem {
  readonly kind: "interaction";
  readonly interactionId: LinkedFlowInteractionId;
}

export interface LinkedFlowGroup {
  readonly kind: "group";
  readonly id: string;
  readonly label: string;
  readonly body: readonly LinkedFlowBodyItem[];
  readonly declaration?: SourceLocation;
}

export interface LinkedFlowLoop {
  readonly kind: "loop";
  readonly id: string;
  readonly label: string;
  readonly body: readonly LinkedFlowBodyItem[];
  readonly declaration?: SourceLocation;
}

export interface LinkedFlowConditionBranch {
  readonly kind: "if" | "else-if" | "else";
  readonly id: string;
  readonly label: string;
  readonly body: readonly LinkedFlowBodyItem[];
  readonly declaration?: SourceLocation;
}

export interface LinkedFlowCondition {
  readonly kind: "condition";
  readonly id: string;
  readonly branches: readonly LinkedFlowConditionBranch[];
  readonly declaration?: SourceLocation;
}

export interface LinkedFlowReference {
  readonly kind: "reference";
  readonly id: string;
  readonly targetFlowId: string;
  readonly targetSourceIdentity?: string;
  readonly resolved: boolean;
  readonly declaration?: SourceLocation;
}

export interface LinkedFlow {
  readonly id: string;
  readonly sourceIdentity: string;
  readonly declaration?: SourceLocation;
  readonly attributes: Readonly<Record<string, readonly string[]>>;
  readonly participants: readonly LinkedFlowParticipant[];
  readonly interactions: readonly LinkedFlowInteraction[];
  readonly body: readonly LinkedFlowBodyItem[];
}

export interface FlowEdgeParticipation {
  readonly flowId: string;
  readonly interactionId: LinkedFlowInteractionId;
  readonly ordinal: number;
  readonly traversalDirection: "forward" | "reverse";
}

export interface FlowDeploymentParticipation extends FlowEdgeParticipation {
  readonly logicalEdgeId?: LinkedEdgeId;
  readonly deploymentEdgeId: LinkedEdgeId;
  readonly environment?: string;
  readonly physicalOrder: number;
  readonly physicalTraversalDirection: "forward" | "reverse";
  readonly physicalContinuousFromPrevious: boolean;
}

export type FlowInfrastructureExposureKind = "placement" | "use" | "route";

export interface FlowInfrastructureExposure extends FlowEdgeParticipation {
  readonly infrastructureId: string;
  readonly kind: FlowInfrastructureExposureKind;
  readonly conformance: LinkedFlowInteraction["conformance"];
  readonly logicalEdgeId?: LinkedEdgeId;
  readonly deploymentEdgeId?: LinkedEdgeId;
  readonly environment?: string;
  readonly evidencePath: readonly string[];
}

export interface FlowInteractionRealization extends FlowEdgeParticipation {
  readonly conformance: LinkedFlowInteraction["conformance"];
  readonly environment?: string;
  readonly status: "mapped" | "unmapped";
  readonly reason?: "missing-wire" | "ambiguous-wire" | "missing-deployment-projection";
  readonly logicalEdgeIds: readonly LinkedEdgeId[];
  readonly deploymentEdgeIds: readonly LinkedEdgeId[];
  readonly infrastructureIds: readonly string[];
}

export interface LinkedEdge {
  readonly id: LinkedEdgeId;
  readonly source: string;
  readonly target: string;
  readonly originSource?: string;
  readonly originTarget?: string;
  readonly projectionOrigins?: readonly ProjectionOrigin[];
  readonly projectionRoot?: string;
  readonly operator: string;
  readonly type: string;
  readonly sourceIdentity: string;
  readonly declaration?: SourceLocation;
  readonly attributes: Readonly<Record<string, readonly string[]>>;
  readonly semanticAttributes?: Readonly<Record<string, readonly string[]>>;
  readonly semanticAttributeNames?: Readonly<Record<string, string>>;
  readonly listAttributes?: readonly string[];
  readonly referenceAttributes?: readonly string[];
  readonly note?: string;
  readonly noteSource?: SourceLocation;
  readonly annotations?: readonly LinkedAnnotation[];
  readonly projected?: boolean;
  readonly projectionScope?: string;
  readonly sourcePlacement?: string;
  readonly targetPlacement?: string;
}

export interface ProjectionOrigin {
  readonly source: string;
  readonly target: string;
  readonly logicalEdgeId?: LinkedEdgeId;
  readonly sourceIdentity?: string;
  readonly declaration?: SourceLocation;
}

export interface LinkedAnnotation {
  readonly name: string;
  readonly value?: string;
  readonly source?: SourceLocation;
}

export type OperatorImplementationApiVersion = "insight.operator.v1";

export interface OperatorImplementationV1 {
  readonly apiVersion: OperatorImplementationApiVersion;
  invoke(input: OperatorInvocationInputV1): OperatorInvocationResultV1;
}

export interface OperatorImplementationRegistry {
  resolve(id: string): OperatorImplementationV1 | undefined;
}

/**
 * Input for an operator implementation invocation.
 *
 * This contract deliberately does not expose the linked graph. During link
 * materialization there is no final graph yet, and constructing a partial
 * graph for every invocation makes linking grow quadratically. Graph access
 * must only be reintroduced together with an explicit lifecycle and a measured
 * performance budget.
 */
export interface OperatorInvocationInputV1 {
  readonly execution: OperatorExecutionV1;
  readonly invocation: OperatorInvocationV1;
  readonly projector: ReadonlyProjectionApiV1;
  readonly from?: LinkedElement;
  readonly to?: LinkedElement;
  readonly scope: OperatorInvocationScopeV1;
}

export interface OperatorExecutionV1 {
  readonly implementation: string;
  readonly mode: "link" | "projection" | "render";
}

export interface OperatorInvocationV1 {
  readonly operator: OperatorDefinition;
  readonly sourceIdentity: string;
  readonly declaration?: SourceLocation;
  readonly owner?: LinkedElement;
  readonly carrier?: LinkedElement;
  readonly from?: LinkedElement;
  readonly to?: LinkedElement;
  readonly target?: LinkedElement;
  readonly edge?: LinkedEdge;
  readonly attributes: Readonly<Record<string, readonly string[]>>;
  readonly annotations?: readonly LinkedAnnotation[];
}

export interface OperatorInvocationScopeV1 {
  readonly context?: LinkedContext;
  readonly sourceIdentity?: string;
  readonly owner?: LinkedElement;
  readonly deployments?: readonly LinkedElement[];
  readonly values?: Readonly<Record<string, readonly string[]>>;
}

export interface ReadonlyProjectionApiV1 {
  resolveSlot(input: ProjectionSlotResolveInputV1): readonly LinkedElement[];
  project(input: ProjectionApplyInputV1): OperatorInvocationResultV1;
}

export interface ProjectionSlotResolveInputV1 {
  readonly owner: LinkedElement;
  readonly slotType: string;
  readonly slotName: string;
  readonly scope?: OperatorInvocationScopeV1;
}

export interface ProjectionApplyInputV1 {
  readonly type: string;
  readonly from?: LinkedElement;
  readonly to?: LinkedElement;
  readonly this?: LinkedElement;
  readonly owner?: LinkedElement;
  readonly scope?: OperatorInvocationScopeV1;
}

export interface OperatorInvocationResultV1 {
  readonly elements?: readonly LinkedElement[];
  readonly edges?: readonly LinkedEdge[];
  readonly placements?: readonly OperatorPlacementV1[];
  readonly diagnostics?: readonly LanguageDiagnostic[];
}

export interface OperatorPlacementV1 {
  readonly child: string;
  readonly parent: string;
  readonly sourceIdentity: string;
  readonly declaration?: SourceLocation;
}

export interface DuplicateLinkedEdgeGroup {
  readonly source: string;
  readonly operator: string;
  readonly target: string;
  readonly edges: readonly LinkedEdge[];
}

export interface ResolvedPresentation {
  readonly name: string;
  readonly basePresentation?: string;
  readonly assignments: Readonly<Record<string, string>>;
  readonly sections: Readonly<Record<string, Readonly<Record<string, string>>>>;
}

export interface LinkProjectResult {
  readonly querySchema?: LanguageSnapshot;
  readonly diagnostics: readonly LanguageDiagnostic[];
  readonly graph: IndexedGraph;
  readonly contexts: readonly LinkedContext[];
  readonly elements: readonly LinkedElement[];
  readonly imports: readonly LinkedImport[];
  readonly edges: readonly LinkedEdge[];
  readonly flows: readonly LinkedFlow[];
  readonly tabRoots: Readonly<Record<string, readonly string[]>>;
  readonly duplicateEdges: readonly DuplicateLinkedEdgeGroup[];
  readonly presentations: Readonly<Record<string, ResolvedPresentation>>;
}

export interface DeploymentEnvironment {
  readonly id: string;
  readonly name?: string;
}

export interface DeclaredDeploymentEnvironment extends DeploymentEnvironment {
  readonly sourceIdentity: string;
}

export interface QueryScope {
  readonly context?: string;
  readonly tab?: string;
  readonly view?: BuiltinDiagramView;
  readonly pipeline?: QueryViewPipelineDefinition;
  readonly environment?: string;
}

export interface RenderGraphEdge {
  readonly edge: LinkedEdge;
  readonly source: string;
  readonly target: string;
  readonly derived: boolean;
  readonly projected: boolean;
  readonly observedOnly?: boolean;
  readonly flowParticipations?: readonly FlowRenderParticipation[];
  readonly flowRoutes?: readonly FlowRenderRoute[];
}

export interface FlowRenderRoute {
  readonly routeId: string;
  readonly traversalDirection: FlowEdgeParticipation["traversalDirection"];
  readonly environment?: string;
  readonly physicalOrder?: number;
  readonly physicalContinuousFromPrevious?: boolean;
}

export interface FlowInfrastructureRoute {
  readonly routeId: string;
  readonly kind: FlowInfrastructureExposureKind;
  readonly environment?: string;
  readonly evidencePath: readonly string[];
}

export interface FlowRenderParticipation extends FlowEdgeParticipation {
  readonly sourceIdentity: string;
  readonly conformance: LinkedFlowInteraction["conformance"];
  readonly environment?: string;
  readonly physicalOrder?: number;
  readonly physicalContinuousFromPrevious?: boolean;
  readonly playbackOrder?: number;
  readonly playbackContinuousFromPrevious?: boolean;
}

export interface RenderGraphGroup {
  readonly owner: string;
  readonly label?: string;
  readonly elements: readonly string[];
}

export interface IsolateRenderGraphLayout {
  readonly kind: "isolate";
  readonly focus: string;
  readonly focusOccurrences?: readonly string[];
  readonly incoming: readonly string[];
  readonly outgoing: readonly string[];
}

export type RenderGraphLayout = IsolateRenderGraphLayout;

export interface RenderGraph {
  readonly context: string;
  readonly elements: Readonly<Record<string, LinkedElement>>;
  readonly edges: readonly RenderGraphEdge[];
  readonly groups: readonly RenderGraphGroup[];
  readonly externalElements: readonly string[];
  readonly layout?: RenderGraphLayout;
}

export interface VisibleIdentifier {
  readonly deploymentUseNames?: readonly string[];
  readonly deploymentEnvironments?: readonly string[];
  readonly label: string;
  readonly type?: string;
  readonly imported?: boolean;
  readonly documentation?: CompletionDocumentation;
}

export interface ContextualIdentifier extends VisibleIdentifier {
  readonly contextId: string;
}

export interface ListFrame {
  readonly indent: number;
  readonly ownerType: string;
  readonly attribute: string;
  readonly hasDirectValue?: boolean;
}

export interface ElementFrame {
  readonly identifier?: string;
  readonly referenceContext?: string;
  readonly indent: number;
  readonly type: string;
  readonly parentType?: string;
  readonly completionTypes?: readonly string[];
  readonly assignedAttributes: ReadonlySet<string>;
}

export interface CompletionScope {
  readonly mode: "ambiguous" | "definition" | "architecture" | "flow";
  readonly contextId?: string;
  readonly visibleContexts: ReadonlySet<string>;
  readonly rootTypes?: ReadonlyMap<string, string>;
  readonly visibleTypes: ReadonlySet<string>;
  readonly visibleIdentifiers: ReadonlyMap<string, VisibleIdentifier>;
  readonly contextualIdentifiers: readonly ContextualIdentifier[];
  readonly frames: readonly ElementFrame[];
  readonly operatorFrames: readonly ElementFrame[];
  readonly lists: readonly ListFrame[];
  readonly currentOperatorSpelling?: string;
}

export type FileContext = CompletionScope;

export interface ParsedInsightFile {
  readonly syntax: SyntaxContext;
  readonly context: CompletionScope;
}

export interface CompletionRequest {
  readonly sourceName: string;
  readonly source: string;
  readonly cursorOffset: number;
  readonly snapshot: LanguageSnapshot;
  readonly indexedIdentifiers?: ReadonlyMap<string, VisibleIdentifier>;
  readonly contextualIdentifiers?: readonly ContextualIdentifier[];
  readonly contextIds?: readonly string[];
  readonly rootTypes?: ReadonlyMap<string, string>;
}

export interface InsightSyntaxProvider {
  parse(request: CompletionRequest): ParsedInsightFile;
}
