import {
  isBuiltinDiagramView,
  type BuiltinDiagramView,
  type CompletionDocumentation,
  type CompletionKind,
  type DiagramQuickActionMetadata,
  type FlowSequenceDiagram,
  type FlowSequenceBodyItem,
  type FlowInfrastructureImpactMetadata,
  type LanguageSnapshot,
  type QueryParameterValue,
  type QueryTableResult
} from '@insight/language';
import { ContractValidationError, array, boolean, number, record, string } from './validation.js';
import type { DiagramDiffRevisionCatalogue } from './versioned-repository.js';
import type { DiagramNotice } from './diagram-state.js';

const COMPLETION_KINDS = new Set<CompletionKind>([
  'KEYWORD', 'TYPE', 'CONSTRUCTOR', 'OPERATOR', 'ATTRIBUTE',
  'IDENTIFIER', 'ENUM_VALUE', 'ANNOTATION', 'NEWLINE'
]);

export type WebviewDiagnostic = {
  sourceName: string;
  line?: number;
  column?: number;
  endLine?: number;
  endColumn?: number;
  level?: string;
  code?: string;
  message: string;
};

export type WebviewCompletionItem = {
  label: string;
  insertText?: string;
  kind: CompletionKind;
  typeName?: string;
  imported?: boolean;
  documentation?: CompletionDocumentation;
  iconId?: string;
};

export type WebviewQueryScopeChoice = {
  value: string;
  label: string;
  typeName?: string;
};

export type WebviewQueryScopeState = {
  readonly enabled: boolean;
  readonly tab?: string;
  readonly context?: string;
  readonly sources: readonly WebviewQueryScopeChoice[];
  readonly contexts: readonly WebviewQueryScopeChoice[];
};

export type WebviewPreviewState = {
  view: BuiltinDiagramView;
  query: string;
  environment?: string;
  contextId?: string;
  sourceName: string;
  fileName: string;
  source: string;
  svg?: string;
  dot?: string;
  error?: string;
  queryResult?: QueryTableResult;
  parameters?: Readonly<Record<string, QueryParameterValue>>;
  quickActionMetadata?: DiagramQuickActionMetadata;
  flowDiagrams?: readonly FlowSequenceDiagram[];
  infrastructureFlowImpacts?: FlowInfrastructureImpactMetadata;
  diagramNotice?: DiagramNotice;
};

export type WebviewFindPathMode =
  | { status: 'idle' }
  | {
      status: 'selecting-target';
      sourceId: string;
      sourceTitle: string;
    }
  | { status: 'resolving-path'; sourceId: string; sourceTitle: string; targetId: string; targetTitle: string }
  | { status: 'showing-path'; sourceId: string; sourceTitle: string; targetId: string; targetTitle: string };

export type WebviewIsolateMode =
  | { status: 'idle' }
  | { status: 'showing-isolate' | 'showing-drill-down'; elementId: string; elementTitle: string };

export type WebviewDeploymentMode =
  | { status: 'idle' }
  | {
      status: 'showing-deployment';
      elementId: string;
      elementTitle: string;
      environment: string;
      focusElementIds: readonly string[];
    };

export type WebviewDiagramDiffPickerState =
  | { status: 'closed' }
  | { status: 'loading'; source: string; elementId: string }
  | { status: 'ready'; source: string; elementId: string; catalogue: DiagramDiffRevisionCatalogue; before?: string; after: string; validationError?: string }
  | { status: 'error'; source: string; elementId: string; message: string };

export type WebviewDiagramDiffMode =
  | { status: 'idle' }
  | {
      status: 'showing-diff';
      before: string;
      after: string;
      beforeShort: string;
      afterShort: string;
      currentRevision: string;
      selectedElementId: string;
    };

export type ControlsWebviewToHostMessage =
  | { command: 'ready' }
  | { command: 'render'; view: BuiltinDiagramView; query: string }
  | { command: 'clipboardRead'; requestId: number }
  | { command: 'clipboardWrite'; text: string };

export type ControlsHostToWebviewMessage =
  | { command: 'state'; view?: BuiltinDiagramView; query?: string; readOnly?: boolean; focusQuery?: boolean }
  | { command: 'clipboardText'; requestId: number; text: string };

export type WorkbenchWebviewToHostMessage =
  | { command: 'ready' }
  | { command: 'cancel' }
  | { command: 'sourceChanged'; source: string }
  | { command: 'selectQueryScope'; variable: 'tab' | 'context'; value: string }
  | { command: 'render'; view: BuiltinDiagramView; query: string; parameters?: Readonly<Record<string, QueryParameterValue>> }
  | { command: 'selectDeploymentEnvironment' }
  | { command: 'refresh' }
  | {
    command: 'download';
    kind: 'source' | 'svg' | 'png' | 'dot' | 'csv' | 'json';
    diagram?: { fileName: string; svg: string };
  }
  | { command: 'editQuery'; view: BuiltinDiagramView; query: string }
  | { command: 'png'; dataUrl: string }
  | { command: 'complete'; requestId: number; sourceName: string; source: string; cursorOffset: number }
  | { command: 'clipboardRead'; requestId: number }
  | { command: 'clipboardWrite'; text: string }
  | { command: 'diagramQuickAction'; action: 'drill-down' | 'isolate' | 'show-deployment' | 'go-to-declaration' | 'find-path' | 'diff'; elementId: string }
  | { command: 'compareDiagramDiff'; before: string; after: string; elementId: string }
  | { command: 'cancelDiagramDiffPicker' }
  | { command: 'cancelDiagramDiff' }
  | { command: 'selectPathTarget'; elementId: string }
  | { command: 'reverseFindPath' }
  | { command: 'cancelFindPath' }
  | { command: 'backQuickAction' }
  | { command: 'closeQuickActions' }
  | { command: 'openDeclaration'; declaration: { source: string; line: number; column: number } };

export type WorkbenchHostToWebviewMessage =
  | {
    command: 'source'; source: string; sourceName: string; fileName: string; view: BuiltinDiagramView; query: string;
    environment?: string; parameters?: Readonly<Record<string, QueryParameterValue>>; diagnostics?: WebviewDiagnostic[]; symbols?: LanguageSnapshot; readOnly?: boolean;
    queries?: Readonly<Record<BuiltinDiagramView, string>>; queryScope?: WebviewQueryScopeState; versioningAvailable?: boolean;
  }
  | { command: 'query'; view: BuiltinDiagramView; query: string; environment?: string; parameters?: Readonly<Record<string, QueryParameterValue>> }
  | { command: 'preview'; state: WebviewPreviewState }
  | { command: 'diagnostics'; diagnostics: WebviewDiagnostic[] }
  | { command: 'queryScope'; state: WebviewQueryScopeState; versioningAvailable?: boolean }
  | { command: 'completionResult'; requestId: number; items: WebviewCompletionItem[]; replacementStartOffset?: number; replacementEndOffset?: number; isIncomplete?: boolean }
  | { command: 'clipboardText'; requestId: number; text: string }
  | { command: 'exportPng'; svg: string }
  | { command: 'findPathMode'; state: WebviewFindPathMode }
  | { command: 'isolateMode'; state: WebviewIsolateMode }
  | { command: 'deploymentMode'; state: WebviewDeploymentMode }
  | { command: 'diagramDiffPicker'; state: WebviewDiagramDiffPickerState }
  | { command: 'diagramDiffMode'; state: WebviewDiagramDiffMode }
  | { command: 'reveal'; line: number; column: number };

export type PreviewWebviewToHostMessage = { command: 'ready' } | { command: 'png'; dataUrl: string };
export type PreviewHostToWebviewMessage =
  | { command: 'preview'; state: WebviewPreviewState }
  | { command: 'exportPng'; svg: string };

export function parseControlsWebviewToHostMessage(value: unknown): ControlsWebviewToHostMessage {
  const input = commandRecord(value);
  switch (input.command) {
    case 'ready': return { command: 'ready' };
    case 'render': return { command: 'render', view: view(input.view), query: string(input.query, 'query') };
    case 'clipboardRead': return { command: 'clipboardRead', requestId: number(input.requestId, 'requestId') };
    case 'clipboardWrite': return { command: 'clipboardWrite', text: string(input.text, 'text') };
    default: throw unknownCommand(input.command);
  }
}

export function parseControlsHostToWebviewMessage(value: unknown): ControlsHostToWebviewMessage {
  const input = commandRecord(value);
  if (input.command === 'clipboardText') {
    return { command: 'clipboardText', requestId: number(input.requestId, 'requestId'), text: string(input.text, 'text') };
  }
  if (input.command !== 'state') throw unknownCommand(input.command);
  return {
    command: 'state',
    ...(input.view === undefined ? {} : { view: view(input.view) }),
    ...(input.query === undefined ? {} : { query: string(input.query, 'query') }),
    ...(input.readOnly === undefined ? {} : { readOnly: boolean(input.readOnly, 'readOnly') }),
    ...(input.focusQuery === undefined ? {} : { focusQuery: boolean(input.focusQuery, 'focusQuery') })
  };
}

export function parseWorkbenchWebviewToHostMessage(value: unknown): WorkbenchWebviewToHostMessage {
  const input = commandRecord(value);
  switch (input.command) {
    case 'ready': case 'cancel': case 'selectDeploymentEnvironment': case 'refresh':
    case 'reverseFindPath': case 'cancelFindPath': case 'backQuickAction': case 'closeQuickActions': case 'cancelDiagramDiffPicker': case 'cancelDiagramDiff': return { command: input.command };
    case 'sourceChanged': return { command: 'sourceChanged', source: string(input.source, 'source') };
    case 'selectQueryScope': {
      const variable = string(input.variable, 'variable');
      if (variable !== 'tab' && variable !== 'context') throw new ContractValidationError('query scope variable is invalid');
      return { command: 'selectQueryScope', variable, value: string(input.value, 'value') };
    }
    case 'render': return {
      command: 'render', view: view(input.view), query: string(input.query, 'query'),
      ...(input.parameters === undefined ? {} : { parameters: queryParameters(input.parameters) })
    };
    case 'editQuery': return { command: 'editQuery', view: view(input.view), query: string(input.query, 'query') };
    case 'download': {
      const kind = string(input.kind, 'kind');
      if (!['source', 'svg', 'png', 'dot', 'csv', 'json'].includes(kind)) throw new ContractValidationError('download kind is invalid');
      const diagram = input.diagram === undefined ? undefined : record(input.diagram, 'diagram');
      return {
        command: 'download',
        kind: kind as 'source' | 'svg' | 'png' | 'dot' | 'csv' | 'json',
        ...(diagram === undefined ? {} : {
          diagram: {
            fileName: string(diagram.fileName, 'diagram.fileName'),
            svg: string(diagram.svg, 'diagram.svg')
          }
        })
      };
    }
    case 'png': return { command: 'png', dataUrl: string(input.dataUrl, 'dataUrl') };
    case 'complete': return {
      command: 'complete', requestId: number(input.requestId, 'requestId'), sourceName: string(input.sourceName, 'sourceName'),
      source: string(input.source, 'source'), cursorOffset: number(input.cursorOffset, 'cursorOffset')
    };
    case 'clipboardRead': return { command: 'clipboardRead', requestId: number(input.requestId, 'requestId') };
    case 'clipboardWrite': return { command: 'clipboardWrite', text: string(input.text, 'text') };
    case 'diagramQuickAction': {
      const action = string(input.action, 'action');
      if (!['drill-down', 'isolate', 'show-deployment', 'go-to-declaration', 'find-path', 'diff'].includes(action)) {
        throw new ContractValidationError('diagram quick action is invalid');
      }
      return {
        command: 'diagramQuickAction',
        action: action as 'drill-down' | 'isolate' | 'show-deployment' | 'go-to-declaration' | 'find-path' | 'diff',
        elementId: string(input.elementId, 'elementId')
      };
    }
    case 'compareDiagramDiff': return {
      command: 'compareDiagramDiff',
      before: string(input.before, 'before'),
      after: string(input.after, 'after'),
      elementId: string(input.elementId, 'elementId')
    };
    case 'selectPathTarget': return { command: 'selectPathTarget', elementId: string(input.elementId, 'elementId') };
    case 'openDeclaration': {
      const declaration = record(input.declaration, 'declaration');
      return { command: 'openDeclaration', declaration: {
        source: string(declaration.source, 'declaration.source'), line: number(declaration.line, 'declaration.line'),
        column: number(declaration.column, 'declaration.column')
      } };
    }
    default: throw unknownCommand(input.command);
  }
}

export function parseWorkbenchHostToWebviewMessage(value: unknown): WorkbenchHostToWebviewMessage {
  const input = commandRecord(value);
  switch (input.command) {
    case 'source': return {
      command: 'source', source: string(input.source, 'source'), sourceName: string(input.sourceName, 'sourceName'),
      fileName: string(input.fileName, 'fileName'), view: view(input.view), query: string(input.query, 'query'),
      ...(input.environment === undefined ? {} : { environment: string(input.environment, 'environment') }),
      ...(input.parameters === undefined ? {} : { parameters: queryParameters(input.parameters) }),
      ...(input.diagnostics === undefined ? {} : { diagnostics: diagnostics(input.diagnostics, 'diagnostics') }),
      ...(input.symbols === undefined ? {} : { symbols: input.symbols as LanguageSnapshot }),
      ...(input.readOnly === undefined ? {} : { readOnly: boolean(input.readOnly, 'readOnly') }),
      ...(input.queries === undefined ? {} : { queries: queryRecord(input.queries) }),
      ...(input.queryScope === undefined ? {} : { queryScope: queryScopeState(input.queryScope) }),
      ...(input.versioningAvailable === undefined ? {} : { versioningAvailable: boolean(input.versioningAvailable, 'versioningAvailable') })
    };
    case 'query': return {
      command: 'query', view: view(input.view), query: string(input.query, 'query'),
      ...(input.environment === undefined ? {} : { environment: string(input.environment, 'environment') }),
      ...(input.parameters === undefined ? {} : { parameters: queryParameters(input.parameters) })
    };
    case 'preview': return { command: 'preview', state: previewState(input.state) };
    case 'diagnostics': return { command: 'diagnostics', diagnostics: diagnostics(input.diagnostics, 'diagnostics') };
    case 'queryScope': return {
      command: 'queryScope', state: queryScopeState(input.state),
      ...(input.versioningAvailable === undefined ? {} : { versioningAvailable: boolean(input.versioningAvailable, 'versioningAvailable') })
    };
    case 'completionResult': return {
      command: 'completionResult', requestId: number(input.requestId, 'requestId'), items: completionItems(input.items),
      ...(input.replacementStartOffset === undefined ? {} : { replacementStartOffset: number(input.replacementStartOffset, 'replacementStartOffset') }),
      ...(input.replacementEndOffset === undefined ? {} : { replacementEndOffset: number(input.replacementEndOffset, 'replacementEndOffset') }),
      ...(input.isIncomplete === undefined ? {} : { isIncomplete: boolean(input.isIncomplete, 'isIncomplete') })
    };
    case 'clipboardText': return { command: 'clipboardText', requestId: number(input.requestId, 'requestId'), text: string(input.text, 'text') };
    case 'exportPng': return { command: 'exportPng', svg: string(input.svg, 'svg') };
    case 'findPathMode': return { command: 'findPathMode', state: findPathMode(input.state) };
    case 'isolateMode': return { command: 'isolateMode', state: isolateMode(input.state) };
    case 'deploymentMode': return { command: 'deploymentMode', state: deploymentMode(input.state) };
    case 'diagramDiffPicker': return { command: 'diagramDiffPicker', state: diagramDiffPickerState(input.state) };
    case 'diagramDiffMode': return { command: 'diagramDiffMode', state: diagramDiffMode(input.state) };
    case 'reveal': return { command: 'reveal', line: number(input.line, 'line'), column: number(input.column, 'column') };
    default: throw unknownCommand(input.command);
  }
}

function queryScopeState(value: unknown): WebviewQueryScopeState {
  const input = record(value, 'query scope');
  return {
    enabled: boolean(input.enabled, 'query scope.enabled'),
    ...(input.tab === undefined ? {} : { tab: string(input.tab, 'query scope.tab') }),
    ...(input.context === undefined ? {} : { context: string(input.context, 'query scope.context') }),
    sources: queryScopeChoices(input.sources, 'query scope.sources'),
    contexts: queryScopeChoices(input.contexts, 'query scope.contexts')
  };
}

function queryScopeChoices(value: unknown, name: string): WebviewQueryScopeChoice[] {
  return array(value, name).map((item, index) => {
    const input = record(item, `${name}[${index}]`);
    return {
      value: string(input.value, `${name}[${index}].value`),
      label: string(input.label, `${name}[${index}].label`),
      ...(input.typeName === undefined ? {} : { typeName: string(input.typeName, `${name}[${index}].typeName`) })
    };
  });
}

export function parsePreviewWebviewToHostMessage(value: unknown): PreviewWebviewToHostMessage {
  const input = commandRecord(value);
  if (input.command === 'ready') return { command: 'ready' };
  if (input.command === 'png') return { command: 'png', dataUrl: string(input.dataUrl, 'dataUrl') };
  throw unknownCommand(input.command);
}

function previewState(value: unknown): WebviewPreviewState {
  const input = record(value, 'preview state');
  return {
    view: view(input.view), query: string(input.query, 'preview.query'), sourceName: string(input.sourceName, 'preview.sourceName'),
    fileName: string(input.fileName, 'preview.fileName'), source: string(input.source, 'preview.source'),
    ...(input.environment === undefined ? {} : { environment: string(input.environment, 'preview.environment') }),
    ...(input.contextId === undefined ? {} : { contextId: string(input.contextId, 'preview.contextId') }),
    ...(input.svg === undefined ? {} : { svg: string(input.svg, 'preview.svg') }),
    ...(input.dot === undefined ? {} : { dot: string(input.dot, 'preview.dot') }),
    ...(input.error === undefined ? {} : { error: string(input.error, 'preview.error') }),
    ...(input.queryResult === undefined ? {} : { queryResult: queryTableResult(input.queryResult) }),
    ...(input.parameters === undefined ? {} : { parameters: queryParameters(input.parameters) }),
    ...(input.quickActionMetadata === undefined ? {} : { quickActionMetadata: quickActionMetadata(input.quickActionMetadata) }),
    ...(input.flowDiagrams === undefined ? {} : { flowDiagrams: flowSequenceDiagrams(input.flowDiagrams) }),
    ...(input.infrastructureFlowImpacts === undefined ? {} : { infrastructureFlowImpacts: flowInfrastructureImpacts(input.infrastructureFlowImpacts) }),
    ...(input.diagramNotice === undefined ? {} : { diagramNotice: diagramNotice(input.diagramNotice) })
  };
}

function flowSequenceDiagrams(value: unknown): readonly FlowSequenceDiagram[] {
  return array(value, 'preview.flowDiagrams').map((item, index) => {
    const label = `preview.flowDiagrams[${index}]`;
    const input = record(item, label);
    return {
      id: string(input.id, `${label}.id`),
      title: string(input.title, `${label}.title`),
      ...(input.description === undefined ? {} : { description: string(input.description, `${label}.description`) }),
      sourceIdentity: string(input.sourceIdentity, `${label}.sourceIdentity`),
      ...(input.declaration === undefined ? {} : { declaration: sourceLocation(input.declaration, `${label}.declaration`) }),
      participants: array(input.participants, `${label}.participants`).map((participant, participantIndex) => {
        const participantLabel = `${label}.participants[${participantIndex}]`;
        const value = record(participant, participantLabel);
        const kind = string(value.kind, `${participantLabel}.kind`);
        if (kind !== 'imported' && kind !== 'local' && kind !== 'unresolved') {
          throw new ContractValidationError(`${participantLabel}.kind is invalid`);
        }
        return {
          id: string(value.id, `${participantLabel}.id`),
          localId: string(value.localId, `${participantLabel}.localId`),
          label: string(value.label, `${participantLabel}.label`),
          kind,
          type: string(value.type, `${participantLabel}.type`),
          ...(value.elementId === undefined ? {} : { elementId: string(value.elementId, `${participantLabel}.elementId`) }),
          ...(value.declaration === undefined ? {} : { declaration: sourceLocation(value.declaration, `${participantLabel}.declaration`) }),
          attributes: stringArrayRecord(value.attributes, `${participantLabel}.attributes`),
        };
      }),
      steps: array(input.steps, `${label}.steps`).map((step, stepIndex) => {
        const stepLabel = `${label}.steps[${stepIndex}]`;
        const value = record(step, stepLabel);
        const traversalDirection = string(value.traversalDirection, `${stepLabel}.traversalDirection`);
        const conformance = string(value.conformance, `${stepLabel}.conformance`);
        if (traversalDirection !== 'forward' && traversalDirection !== 'reverse') {
          throw new ContractValidationError(`${stepLabel}.traversalDirection is invalid`);
        }
        if (conformance !== 'matched' && conformance !== 'ambiguous' && conformance !== 'missing'
          && conformance !== 'local' && conformance !== 'unresolved') {
          throw new ContractValidationError(`${stepLabel}.conformance is invalid`);
        }
        return {
          id: string(value.id, `${stepLabel}.id`),
          ordinal: number(value.ordinal, `${stepLabel}.ordinal`),
          source: string(value.source, `${stepLabel}.source`),
          target: string(value.target, `${stepLabel}.target`),
          label: string(value.label, `${stepLabel}.label`),
          ...(value.codeSymbol === undefined ? {} : { codeSymbol: string(value.codeSymbol, `${stepLabel}.codeSymbol`) }),
          ...(value.codeSource === undefined ? {} : { codeSource: string(value.codeSource, `${stepLabel}.codeSource`) }),
          ...(value.description === undefined ? {} : { description: string(value.description, `${stepLabel}.description`) }),
          type: string(value.type, `${stepLabel}.type`),
          operator: string(value.operator, `${stepLabel}.operator`),
          authoredOperator: string(value.authoredOperator, `${stepLabel}.authoredOperator`),
          traversalDirection,
          asynchronous: boolean(value.asynchronous, `${stepLabel}.asynchronous`),
          conformance,
          matchedEdgeIds: array(value.matchedEdgeIds, `${stepLabel}.matchedEdgeIds`).map((edgeId, edgeIndex) => string(edgeId, `${stepLabel}.matchedEdgeIds[${edgeIndex}]`)),
          ...(value.declaration === undefined ? {} : { declaration: sourceLocation(value.declaration, `${stepLabel}.declaration`) }),
          attributes: stringArrayRecord(value.attributes, `${stepLabel}.attributes`),
        };
      }),
      ...(input.body === undefined ? {} : { body: flowSequenceBody(input.body, `${label}.body`) }),
      ...(input.referencedBy === undefined ? {} : {
        referencedBy: array(input.referencedBy, `${label}.referencedBy`).map((backlink, backlinkIndex) => {
          const backlinkLabel = `${label}.referencedBy[${backlinkIndex}]`;
          const value = record(backlink, backlinkLabel);
          return {
            flowId: string(value.flowId, `${backlinkLabel}.flowId`),
            title: string(value.title, `${backlinkLabel}.title`),
            ...(value.declaration === undefined ? {} : { declaration: sourceLocation(value.declaration, `${backlinkLabel}.declaration`) }),
          };
        }),
      }),
    };
  });
}

function flowSequenceBody(value: unknown, label: string): readonly FlowSequenceBodyItem[] {
  return array(value, label).map((item, index): FlowSequenceBodyItem => {
    const itemLabel = `${label}[${index}]`;
    const input = record(item, itemLabel);
    const kind = string(input.kind, `${itemLabel}.kind`);
    if (kind === 'interaction') {
      return { kind, stepId: string(input.stepId, `${itemLabel}.stepId`) };
    }
    if (kind === 'group' || kind === 'loop') {
      return {
        kind,
        id: string(input.id, `${itemLabel}.id`),
        label: string(input.label, `${itemLabel}.label`),
        body: flowSequenceBody(input.body, `${itemLabel}.body`),
      };
    }
    if (kind === 'condition') {
      return {
        kind,
        id: string(input.id, `${itemLabel}.id`),
        branches: array(input.branches, `${itemLabel}.branches`).map((branch, branchIndex) => {
          const branchLabel = `${itemLabel}.branches[${branchIndex}]`;
          const parsed = record(branch, branchLabel);
          const branchKind = string(parsed.kind, `${branchLabel}.kind`);
          if (branchKind !== 'if' && branchKind !== 'else-if' && branchKind !== 'else') {
            throw new ContractValidationError(`${branchLabel}.kind is invalid`);
          }
          return {
            kind: branchKind,
            id: string(parsed.id, `${branchLabel}.id`),
            label: string(parsed.label, `${branchLabel}.label`),
            body: flowSequenceBody(parsed.body, `${branchLabel}.body`),
          };
        }),
      };
    }
    if (kind === 'reference') {
      return {
        kind,
        id: string(input.id, `${itemLabel}.id`),
        targetFlowId: string(input.targetFlowId, `${itemLabel}.targetFlowId`),
        title: string(input.title, `${itemLabel}.title`),
        resolved: boolean(input.resolved, `${itemLabel}.resolved`),
        ...(input.declaration === undefined ? {} : { declaration: sourceLocation(input.declaration, `${itemLabel}.declaration`) }),
      };
    }
    throw new ContractValidationError(`${itemLabel}.kind is invalid`);
  });
}

function sourceLocation(value: unknown, label: string): import('@insight/language').SourceLocation {
  const input = record(value, label);
  return {
    sourceName: string(input.sourceName, `${label}.sourceName`),
    line: number(input.line, `${label}.line`),
    column: number(input.column, `${label}.column`),
    ...(input.endLine === undefined ? {} : { endLine: number(input.endLine, `${label}.endLine`) }),
    ...(input.endColumn === undefined ? {} : { endColumn: number(input.endColumn, `${label}.endColumn`) }),
  };
}

function flowInfrastructureImpacts(value: unknown): FlowInfrastructureImpactMetadata {
  const input = record(value, 'preview.infrastructureFlowImpacts');
  return Object.fromEntries(Object.entries(input).map(([infrastructureId, impacts]) => [
    infrastructureId,
    array(impacts, `preview.infrastructureFlowImpacts.${infrastructureId}`).map((impact, index) => {
      const label = `preview.infrastructureFlowImpacts.${infrastructureId}[${index}]`;
      const item = record(impact, label);
      return {
        infrastructureId: string(item.infrastructureId, `${label}.infrastructureId`),
        flowId: string(item.flowId, `${label}.flowId`),
        title: string(item.title, `${label}.title`),
        sourceIdentity: string(item.sourceIdentity, `${label}.sourceIdentity`),
        ...(item.environment === undefined ? {} : { environment: string(item.environment, `${label}.environment`) }),
        ordinals: array(item.ordinals, `${label}.ordinals`).map((ordinal, ordinalIndex) => number(ordinal, `${label}.ordinals[${ordinalIndex}]`)),
        kinds: array(item.kinds, `${label}.kinds`).map((kind, kindIndex) => {
          const parsed = string(kind, `${label}.kinds[${kindIndex}]`);
          if (parsed !== 'placement' && parsed !== 'use' && parsed !== 'route') {
            throw new ContractValidationError(`${label}.kinds[${kindIndex}] is invalid`);
          }
          return parsed;
        }),
        evidencePaths: array(item.evidencePaths, `${label}.evidencePaths`).map((path, pathIndex) =>
          array(path, `${label}.evidencePaths[${pathIndex}]`).map((entry, entryIndex) => string(entry, `${label}.evidencePaths[${pathIndex}][${entryIndex}]`))
        ),
      };
    }),
  ]));
}

function stringArrayRecord(value: unknown, label: string): Readonly<Record<string, readonly string[]>> {
  const input = record(value, label);
  return Object.fromEntries(Object.entries(input).map(([key, item]) => [
    key,
    array(item, `${label}.${key}`).map((entry, index) => string(entry, `${label}.${key}[${index}]`)),
  ]));
}

function diagramNotice(value: unknown): DiagramNotice {
  const input = record(value, 'preview.diagramNotice');
  const kind = string(input.kind, 'preview.diagramNotice.kind');
  if (kind !== 'empty' && kind !== 'waiting' && kind !== 'unavailable') {
    throw new ContractValidationError('preview.diagramNotice.kind is invalid');
  }
  return {
    kind,
    title: string(input.title, 'preview.diagramNotice.title'),
    detail: string(input.detail, 'preview.diagramNotice.detail')
  };
}

function quickActionMetadata(value: unknown): DiagramQuickActionMetadata {
  const input = record(value, 'preview.quickActionMetadata');
  return Object.fromEntries(Object.entries(input).map(([key, value]) => {
    const label = `preview.quickActionMetadata.${key}`;
    const item = record(value, label);
    const declaration = item.declaration === undefined ? undefined : record(item.declaration, `${label}.declaration`);
    return [key, {
      elementId: string(item.elementId, `${label}.elementId`),
      canonicalElementId: string(item.canonicalElementId, `${label}.canonicalElementId`),
      title: string(item.title, `${label}.title`),
      hasChildren: boolean(item.hasChildren, `${label}.hasChildren`),
      hasDeployment: boolean(item.hasDeployment, `${label}.hasDeployment`),
      ...(declaration === undefined ? {} : { declaration: {
        sourceName: string(declaration.sourceName, `${label}.declaration.sourceName`),
        line: number(declaration.line, `${label}.declaration.line`),
        column: number(declaration.column, `${label}.declaration.column`)
      } }),
      isolateEligible: boolean(item.isolateEligible, `${label}.isolateEligible`),
      pathEligible: boolean(item.pathEligible, `${label}.pathEligible`)
    }];
  }));
}

function findPathMode(value: unknown): WebviewFindPathMode {
  const input = record(value, 'find path mode');
  const status = string(input.status, 'find path mode.status');
  if (status === 'idle') return { status };
  if (status === 'selecting-target') return {
    status,
    sourceId: string(input.sourceId, 'find path mode.sourceId'),
    sourceTitle: string(input.sourceTitle, 'find path mode.sourceTitle')
  };
  if (status === 'resolving-path' || status === 'showing-path') return {
    status,
    sourceId: string(input.sourceId, 'find path mode.sourceId'),
    sourceTitle: string(input.sourceTitle, 'find path mode.sourceTitle'),
    targetId: string(input.targetId, 'find path mode.targetId'),
    targetTitle: string(input.targetTitle, 'find path mode.targetTitle')
  };
  throw new ContractValidationError('find path mode status is invalid');
}

function isolateMode(value: unknown): WebviewIsolateMode {
  const input = record(value, 'isolate mode');
  const status = string(input.status, 'isolate mode.status');
  if (status === 'idle') return { status };
  if (status === 'showing-isolate' || status === 'showing-drill-down') return {
    status,
    elementId: string(input.elementId, 'isolate mode.elementId'),
    elementTitle: string(input.elementTitle, 'isolate mode.elementTitle')
  };
  throw new ContractValidationError('isolate mode status is invalid');
}

function deploymentMode(value: unknown): WebviewDeploymentMode {
  const input = record(value, 'deployment mode');
  const status = string(input.status, 'deployment mode.status');
  if (status === 'idle') return { status };
  if (status === 'showing-deployment') return {
    status,
    elementId: string(input.elementId, 'deployment mode.elementId'),
    elementTitle: string(input.elementTitle, 'deployment mode.elementTitle'),
    environment: string(input.environment, 'deployment mode.environment'),
    focusElementIds: array(input.focusElementIds, 'deployment mode.focusElementIds')
      .map((item, index) => string(item, `deployment mode.focusElementIds[${index}]`))
  };
  throw new ContractValidationError('deployment mode status is invalid');
}

function diagramDiffPickerState(value: unknown): WebviewDiagramDiffPickerState {
  const input = record(value, 'diagram diff picker');
  const status = string(input.status, 'diagram diff picker.status');
  if (status === 'closed') return { status };
  const source = string(input.source, 'diagram diff picker.source');
  const elementId = string(input.elementId, 'diagram diff picker.elementId');
  if (status === 'loading') return { status, source, elementId };
  if (status === 'error') {
    return { status, source, elementId, message: string(input.message, 'diagram diff picker.message') };
  }
  if (status !== 'ready') throw new ContractValidationError('diagram diff picker status is invalid');
  return {
    status,
    source,
    elementId,
    catalogue: diagramDiffCatalogue(input.catalogue),
    ...(input.before === undefined ? {} : { before: string(input.before, 'diagram diff picker.before') }),
    after: string(input.after, 'diagram diff picker.after'),
    ...(input.validationError === undefined ? {} : { validationError: string(input.validationError, 'diagram diff picker.validationError') })
  };
}

function diagramDiffCatalogue(value: unknown): DiagramDiffRevisionCatalogue {
  const input = record(value, 'diagram diff catalogue');
  if (input.schemaVersion !== 'diagram-diff-revisions.v1') {
    throw new ContractValidationError('diagram diff catalogue schema is invalid');
  }
  return {
    schemaVersion: 'diagram-diff-revisions.v1',
    workspaceIdentity: string(input.workspaceIdentity, 'diagram diff catalogue.workspaceIdentity'),
    source: string(input.source, 'diagram diff catalogue.source'),
    currentRevision: string(input.currentRevision, 'diagram diff catalogue.currentRevision'),
    revisions: array(input.revisions, 'diagram diff catalogue.revisions').map((value, index) => {
      const item = record(value, `diagram diff catalogue.revisions[${index}]`);
      return {
        id: string(item.id, 'revision.id'),
        shortId: string(item.shortId, 'revision.shortId'),
        actorName: string(item.actorName, 'revision.actorName'),
        ...(item.actorEmail === undefined ? {} : { actorEmail: string(item.actorEmail, 'revision.actorEmail') }),
        createdAt: string(item.createdAt, 'revision.createdAt'),
        summary: string(item.summary, 'revision.summary'),
        sourcePath: string(item.sourcePath, 'revision.sourcePath'),
        current: boolean(item.current, 'revision.current')
      };
    })
  };
}

function diagramDiffMode(value: unknown): WebviewDiagramDiffMode {
  const input = record(value, 'diagram diff mode');
  const status = string(input.status, 'diagram diff mode.status');
  if (status === 'idle') return { status };
  if (status !== 'showing-diff') throw new ContractValidationError('diagram diff mode status is invalid');
  return {
    status,
    before: string(input.before, 'diagram diff mode.before'),
    after: string(input.after, 'diagram diff mode.after'),
    beforeShort: string(input.beforeShort, 'diagram diff mode.beforeShort'),
    afterShort: string(input.afterShort, 'diagram diff mode.afterShort'),
    currentRevision: string(input.currentRevision, 'diagram diff mode.currentRevision'),
    selectedElementId: string(input.selectedElementId, 'diagram diff mode.selectedElementId')
  };
}

function queryParameters(value: unknown): Readonly<Record<string, QueryParameterValue>> {
  const input = record(value, 'query parameters');
  return Object.fromEntries(Object.entries(input).map(([name, item]) => [name, queryParameterValue(item, name)]));
}

function queryParameterValue(value: unknown, name: string): QueryParameterValue {
  if (value === null || typeof value === 'string' || typeof value === 'boolean'
      || (typeof value === 'number' && Number.isFinite(value))) return value;
  if (Array.isArray(value)) return value.map((item) => queryParameterValue(item, name));
  throw new ContractValidationError(`query parameter '${name}' has an invalid value`);
}

function queryTableResult(value: unknown): QueryTableResult {
  const input = record(value, 'preview.queryResult');
  if (input.kind !== 'table' || input.schemaVersion !== 'aiq-table.v1') {
    throw new ContractValidationError('preview.queryResult must be an aiq-table.v1 table result');
  }
  array(input.columns, 'preview.queryResult.columns');
  array(input.rows, 'preview.queryResult.rows');
  record(input.metadata, 'preview.queryResult.metadata');
  return value as QueryTableResult;
}

function diagnostics(value: unknown, label: string): WebviewDiagnostic[] {
  return array(value, label).map((item, index) => {
    const itemLabel = `${label}[${index}]`;
    const input = record(item, itemLabel);
    return {
      sourceName: string(input.sourceName, `${itemLabel}.sourceName`),
      message: string(input.message, `${itemLabel}.message`),
      ...(input.line === undefined ? {} : { line: number(input.line, `${itemLabel}.line`) }),
      ...(input.column === undefined ? {} : { column: number(input.column, `${itemLabel}.column`) }),
      ...(input.endLine === undefined ? {} : { endLine: number(input.endLine, `${itemLabel}.endLine`) }),
      ...(input.endColumn === undefined ? {} : { endColumn: number(input.endColumn, `${itemLabel}.endColumn`) }),
      ...(input.level === undefined ? {} : { level: string(input.level, `${itemLabel}.level`) }),
      ...(input.code === undefined ? {} : { code: string(input.code, `${itemLabel}.code`) })
    };
  });
}

function completionItems(value: unknown): WebviewCompletionItem[] {
  return array(value, 'items').map((item, index) => {
    const itemLabel = `items[${index}]`;
    const input = record(item, itemLabel);
    const kind = string(input.kind, `${itemLabel}.kind`) as CompletionKind;
    if (!COMPLETION_KINDS.has(kind)) throw new ContractValidationError(`${itemLabel}.kind is invalid`);
    return {
      label: string(input.label, `${itemLabel}.label`),
      kind,
      ...(input.typeName === undefined ? {} : { typeName: string(input.typeName, `${itemLabel}.typeName`) }),
      ...(input.insertText === undefined ? {} : { insertText: string(input.insertText, `${itemLabel}.insertText`) }),
      ...(input.imported === undefined ? {} : { imported: boolean(input.imported, `${itemLabel}.imported`) }),
      ...(input.iconId === undefined ? {} : { iconId: string(input.iconId, `${itemLabel}.iconId`) }),
      ...(input.documentation === undefined
        ? {}
        : { documentation: completionDocumentation(input.documentation, `${itemLabel}.documentation`) })
    };
  });
}

function completionDocumentation(value: unknown, label: string): CompletionDocumentation {
  const input = record(value, label);
  return {
    ...(input.header === undefined ? {} : { header: string(input.header, `${label}.header`) }),
    ...(input.subtitle === undefined ? {} : { subtitle: string(input.subtitle, `${label}.subtitle`) }),
    ...(input.body === undefined ? {} : { body: string(input.body, `${label}.body`) }),
    ...(input.type === undefined ? {} : { type: completionTypeDocumentation(input.type, `${label}.type`) })
  };
}

function completionTypeDocumentation(value: unknown, label: string): NonNullable<CompletionDocumentation['type']> {
  const input = record(value, label);
  return {
    abstract: boolean(input.abstract, `${label}.abstract`),
    ...(input.baseType === undefined ? {} : { baseType: string(input.baseType, `${label}.baseType`) }),
    constructors: array(input.constructors, `${label}.constructors`).map((value, index) => {
      const constructorLabel = `${label}.constructors[${index}]`;
      const constructor = record(value, constructorLabel);
      return {
        spelling: string(constructor.spelling, `${constructorLabel}.spelling`),
        ownerType: string(constructor.ownerType, `${constructorLabel}.ownerType`)
      };
    })
  };
}

function queryRecord(value: unknown): Readonly<Record<BuiltinDiagramView, string>> {
  const input = record(value, 'queries');
  const queries = {} as Record<BuiltinDiagramView, string>;
  for (const [key, query] of Object.entries(input)) {
    const queryView = view(key);
    queries[queryView] = string(query, `queries.${key}`);
  }
  return queries;
}

function commandRecord(value: unknown): Record<string, unknown> & { command: string } {
  const input = record(value, 'webview message');
  return { ...input, command: string(input.command, 'command') };
}

function view(value: unknown): BuiltinDiagramView {
  if (!isBuiltinDiagramView(value)) throw new ContractValidationError('view must be a built-in diagram view');
  return value;
}

function unknownCommand(command: string): ContractValidationError {
  return new ContractValidationError(`Unknown webview command '${command}'`);
}
