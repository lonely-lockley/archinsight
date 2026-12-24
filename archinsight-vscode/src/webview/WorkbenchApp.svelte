<script lang="ts">
  import { onDestroy, onMount, tick } from 'svelte';
  import type * as Monaco from 'monaco-editor/editor/editor.api';
  import {
    BUILTIN_VIEW_QUERIES,
    completeAiq,
    coreLanguageSnapshot,
    diagramElementMetadata,
    queryVariableOccurrences,
    type BuiltinDiagramView,
    type DiagramQuickActionMetadata,
    type FlowSequenceDiagram,
    type FlowInfrastructureImpactMetadata,
    type LanguageSnapshot,
    type QueryTableResult
  } from '@insight/language';
  import {
    completionDisplayLabel,
    completionDocumentationMarkdown,
    completionSortText
  } from '@archinsight/editor-support';
  import {
    parseWorkbenchHostToWebviewMessage,
    type DiagramNotice,
    type WebviewCompletionItem,
    type WebviewDiagnostic,
    type WebviewPreviewState,
    type WebviewQueryScopeState,
    type WorkbenchWebviewToHostMessage
  } from '@archinsight/contracts';
  import WorkspaceEditor from '@archinsight/workbench/workspace-editor';
  import {
    refreshInsightTokenVocabulary,
    type InsightSemanticTokensProvider,
    type InsightTokenVocabulary
  } from '@archinsight/workbench/monaco';
  import { insightEditorOptions, registerInsightMonaco } from '@archinsight/workbench/monaco-session';
  import { openTechnologyIconPicker } from '@archinsight/workbench/technology-icon-picker';
  import { createHtmlDiagramBundle } from '@archinsight/workbench/html-bundle';
  import { sanitizeSvg } from '@archinsight/workbench/svg-sanitizer';
  import { technologyIconEdit, technologyIconQuery } from '@archinsight/workbench/technology-icon-picker-model';
  import { technologyIconCompletionMarkdown } from '@archinsight/workbench/technology-icon-preview';
  import {
    insightDarkTheme,
    insightLightTheme
  } from '@archinsight/workbench/monaco-themes';
  import {
    defaultDiagramMode,
    defaultQuery,
    diagramModeDefinition,
    diagramModeForQuery
  } from '@archinsight/workbench/presets';
  import type { DiagramMode, DisplayedDiagramArtifact, EditorViewMode, MessageView, SourceLocation } from '@archinsight/workbench/types';
  import { registerQueryCompletionProvider, registerQueryLanguage } from '@archinsight/workbench/query-monaco';
  import { createQueryScopeWidgets } from '@archinsight/workbench/query-scope-widgets';
  import {
    idleDeploymentMode,
    idleFindPathMode,
    idleIsolateMode,
    type DeploymentMode,
    type DiagramQuickActionId,
    type DiagramQuickActionAnchor,
    type FindPathMode,
    type IsolateMode
  } from '@archinsight/workbench/diagram-quick-actions';
  import {
    closedDiagramDiffPicker,
    diagramDiffDeclarationSource,
    idleDiagramDiffMode,
    diagramDiffDeclarationNavigationAvailable,
    selectDiagramDiffRevision,
    type DiagramDiffMode,
    type DiagramDiffPickerState
  } from '@archinsight/workbench/versioned-diagram-diff';
  import { exportPng } from './export-png';
  import VscodeDownloadActions from './VscodeDownloadActions.svelte';
  import { renderThemeForBodyClasses } from '../theme';

  type DiagramView = BuiltinDiagramView;

  type CompletionItem = WebviewCompletionItem;

  type CompletionResponse = {
    items: CompletionItem[];
    replacementStartOffset: number;
    replacementEndOffset: number;
    isIncomplete?: boolean;
  };

  type Diagnostic = WebviewDiagnostic;
  type PreviewState = WebviewPreviewState;

  type VscodeApi = {
    postMessage(message: WorkbenchWebviewToHostMessage): void;
  };

  declare const acquireVsCodeApi: () => VscodeApi;

  const vscode = acquireVsCodeApi();
  const defaultViewMode: EditorViewMode = 'split';
  const minDiagramScale = 0.2;
  const maxDiagramScale = 3;

  let monaco: typeof Monaco | undefined;
  let queryResult: QueryTableResult | undefined;
  let resultLoading = false;
  let queryParameters: Readonly<Record<string, import('@insight/language').QueryParameterValue>> = {};
  let editor: Monaco.editor.IStandaloneCodeEditor | undefined;
  let model: Monaco.editor.ITextModel | undefined;
  let themeObserver: MutationObserver | undefined;
  let tokenVocabulary: InsightTokenVocabulary | undefined;
  let semanticTokensProvider: InsightSemanticTokensProvider | undefined;
  let queryCompletionProvider: Monaco.IDisposable | undefined;
  let queryScopeWidgets: ReturnType<typeof createQueryScopeWidgets> | undefined;
  let editorHost: HTMLDivElement;
  let messagesPanel: HTMLElement;
  let suppressEditorChange = false;
  let sourceChangeTimer: ReturnType<typeof setTimeout> | undefined;
  let completionRequestId = 0;
  let clipboardRequestId = 0;
  let pendingReveal: { line: number; column: number } | undefined;
  const completionResolvers = new Map<number, (response: CompletionResponse) => void>();
  const pendingClipboardRequests = new Set<number>();

  let source = '';
  let sourceName = '';
  let fileName = '';
  let svg: string | undefined;
  let diagramNotice: DiagramNotice | undefined;
  let dot: string | undefined;
  let diagramMode: DiagramMode = defaultDiagramMode;
  let query = defaultQuery;
  let viewQueries: Readonly<Record<DiagramView, string>> = BUILTIN_VIEW_QUERIES;
  let deploymentEnvironment: string | undefined;
  let queryVisible = false;
  let queryPanelHeight = 118;
  let viewMode: EditorViewMode = defaultViewMode;
  let diagramScale = 1;
  let diagramFit = false;
  let editorSplitRatio = 50;
  let diagnostics: Diagnostic[] = [];
  let renderError: string | undefined;
  let currentSymbols: LanguageSnapshot = coreLanguageSnapshot;
  let readOnly = false;
  let queryScope: WebviewQueryScopeState = { enabled: false, sources: [], contexts: [] };
  let quickActionMetadata: DiagramQuickActionMetadata = {};
  let flowDiagrams: readonly FlowSequenceDiagram[] = [];
  let infrastructureFlowImpacts: FlowInfrastructureImpactMetadata = {};
  let findPathMode: FindPathMode = idleFindPathMode;
  let isolateMode: IsolateMode = idleIsolateMode;
  let deploymentMode: DeploymentMode = idleDeploymentMode;
  let versioningAvailable = false;
  let diffPickerState: DiagramDiffPickerState = closedDiagramDiffPicker;
  let diffPickerAnchor: DiagramQuickActionAnchor | undefined;
  let diffMode: DiagramDiffMode = idleDiagramDiffMode;
  let displayedDiagramArtifact: DisplayedDiagramArtifact | undefined;

  $: messages = panelMessages(diagnostics, renderError);
  $: workAreaStyle = 'grid-template-rows: minmax(0, 1fr);';
  $: canDownloadDiagram = displayedDiagramArtifact === undefined
    ? svg !== undefined && renderError === undefined
    : displayedDiagramArtifact.svg !== undefined;
  $: declarationNavigationAvailable = diagramDiffDeclarationNavigationAvailable(diffMode);

  onMount(() => {
    window.addEventListener('message', handleMessage);
    window.addEventListener('keydown', handleClipboardKeydown, true);
    document.addEventListener('pointerdown', preventToolbarButtonFocus, true);
    void setupMonaco();
    vscode.postMessage({ command: 'ready' });
  });

  onDestroy(() => {
    window.removeEventListener('message', handleMessage);
    window.removeEventListener('keydown', handleClipboardKeydown, true);
    document.removeEventListener('pointerdown', preventToolbarButtonFocus, true);
    if (sourceChangeTimer !== undefined) {
      clearTimeout(sourceChangeTimer);
    }
    for (const resolve of completionResolvers.values()) {
      resolve({ items: [], replacementStartOffset: 0, replacementEndOffset: 0 });
    }
    completionResolvers.clear();
    pendingClipboardRequests.clear();
    themeObserver?.disconnect();
    queryCompletionProvider?.dispose();
    queryScopeWidgets?.dispose();
    editor?.dispose();
    model?.dispose();
  });

  function preventToolbarButtonFocus(event: PointerEvent): void {
    if (!(event.target instanceof Element)) {
      return;
    }
    if (event.target.closest('.toolbar button') !== null) {
      event.preventDefault();
    }
  }

  async function setupMonaco(): Promise<void> {
    monaco = await import('monaco-editor/editor/editor.api');
    const registration = registerInsightMonaco(monaco, { schemaVersion: 'webview-empty', types: [], constructors: [], operators: [], enums: [], presentations: [] });
    tokenVocabulary = registration.vocabulary;
    semanticTokensProvider = registration.semanticTokensProvider;
    registerQueryLanguage(monaco);
    queryCompletionProvider = registerQueryCompletionProvider(monaco, (source, cursorOffset) => completeAiq({
      source,
      cursorOffset,
      snapshot: currentSymbols,
      parameters: Object.keys(queryParameters)
    }));
    registerCompletionProvider(monaco);
    observeThemeChanges(monaco);
    await tick();
    model = monaco.editor.createModel(source, editorLanguage(), monaco.Uri.parse(`archinsight://tab/${sourceName || 'active.ai'}`));
    editor = monaco.editor.create(editorHost, {
      ...insightEditorOptions,
      model,
      theme: editorTheme(),
    });
    editor.addCommand(monaco.KeyMod.WinCtrl | monaco.KeyCode.Space, () => {
      editor?.trigger('keyboard', 'editor.action.triggerSuggest', {});
    });
    editor.addAction({
      id: 'archinsight.selectTechnologyIcon',
      label: 'Select Technology Icon',
      contextMenuGroupId: 'navigation',
      contextMenuOrder: 20,
      run: async (activeEditor) => {
        const activeModel = activeEditor.getModel();
        const position = activeEditor.getPosition();
        if (activeModel === null || position === null || activeModel.getLanguageId() !== 'insight') return;
        const offset = activeModel.getOffsetAt(position);
        const selected = await openTechnologyIconPicker(technologyIconQuery(activeModel.getValue(), offset));
        if (selected === undefined) return;
        const edit = technologyIconEdit(activeModel.getValue(), offset, selected);
        const from = activeModel.getPositionAt(edit.start);
        const to = activeModel.getPositionAt(edit.end);
        activeEditor.executeEdits('archinsight.selectTechnologyIcon', [{
          range: new monaco!.Range(from.lineNumber, from.column, to.lineNumber, to.column),
          text: edit.text,
          forceMoveMarkers: true,
        }]);
        activeEditor.focus();
      },
    });
    editor.onDidChangeModelContent(() => {
      if (suppressEditorChange || readOnly || model === undefined) {
        return;
      }
      source = model.getValue();
      scheduleSourceChange(source);
    });
    queryScopeWidgets = createQueryScopeWidgets(monaco, editor, {
      state: () => queryScope,
      select(variable, value) {
        vscode.postMessage({ command: 'selectQueryScope', variable, value });
      }
    });
    editor.updateOptions({ readOnly });
    updateSymbols(currentSymbols);
    applyDiagnostics();
    flushPendingReveal();
  }

  function registerCompletionProvider(monacoInstance: typeof Monaco): void {
    monacoInstance.languages.registerCompletionItemProvider('insight', {
      triggerCharacters: ['@', '-', '~', '>', ':', '=', '.', ...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ_'.split('')],
      async provideCompletionItems(currentModel, position) {
        const response = await requestCompletions(currentModel.getValue(), currentModel.getOffsetAt(position));
        const replacementStart = currentModel.getPositionAt(response.replacementStartOffset);
        const replacementEnd = currentModel.getPositionAt(response.replacementEndOffset);
        const range = {
          startLineNumber: replacementStart.lineNumber,
          endLineNumber: replacementEnd.lineNumber,
          startColumn: replacementStart.column,
          endColumn: replacementEnd.column
        };
        return {
          incomplete: response.isIncomplete ?? false,
          suggestions: response.items.map((item) => {
            const documentation = completionDocumentationMarkdown(item.documentation);
            return {
              label: completionDisplayLabel(item),
              insertText: item.insertText ?? item.label,
              insertTextRules: monacoInstance.languages.CompletionItemInsertTextRule.KeepWhitespace,
              kind: completionItemKind(monacoInstance, item),
              range,
              sortText: completionSortText(item),
              ...(item.iconId === undefined ? {} : { iconId: item.iconId }),
              ...(documentation === undefined
                ? {}
                : { documentation: { value: documentation, isTrusted: false, supportHtml: false } })
            };
          })
        };
      },
      async resolveCompletionItem(item) {
        const iconId = (item as Monaco.languages.CompletionItem & { readonly iconId?: string }).iconId;
        if (iconId === undefined) return item;
        const existing = typeof item.documentation === 'string' ? item.documentation : item.documentation?.value;
        const markdown = await technologyIconCompletionMarkdown(iconId, existing);
        if (markdown !== undefined) item.documentation = { value: markdown, isTrusted: false, supportHtml: false };
        return item;
      }
    });
  }

  function requestCompletions(currentSource: string, cursorOffset: number): Promise<CompletionResponse> {
    const requestId = ++completionRequestId;
    const result = new Promise<CompletionResponse>((resolve) => completionResolvers.set(requestId, resolve));
    vscode.postMessage({
      command: 'complete',
      requestId,
      sourceName,
      source: currentSource,
      cursorOffset
    });
    return result;
  }

  function handleMessage(event: MessageEvent<unknown>): void {
    let message;
    try {
      message = parseWorkbenchHostToWebviewMessage(event.data);
    } catch {
      return;
    }
    if (message.command === 'source') {
      resultLoading = false;
      queryResult = undefined;
      sourceName = message.sourceName;
      fileName = message.fileName;
      source = message.source;
      diagnostics = message.diagnostics ?? [];
      diagramMode = diagramModeFromView(message.view);
      query = message.query;
      viewQueries = message.queries ?? BUILTIN_VIEW_QUERIES;
      queryParameters = message.parameters ?? {};
      deploymentEnvironment = message.environment;
      currentSymbols = message.symbols;
      readOnly = message.readOnly ?? false;
      queryScope = message.queryScope ?? { enabled: false, sources: [], contexts: [] };
      versioningAvailable = message.versioningAvailable ?? false;
      diffPickerState = closedDiagramDiffPicker;
      diffPickerAnchor = undefined;
      updateSymbols(currentSymbols);
      editor?.updateOptions({ readOnly });
      applySource(source);
      applyDiagnostics();
      queryScopeWidgets?.refresh();
      return;
    }
    if (message.command === 'query') {
      resultLoading = false;
      queryResult = undefined;
      diagramMode = diagramModeFromView(message.view);
      query = message.query;
      queryParameters = message.parameters ?? {};
      deploymentEnvironment = message.environment;
      return;
    }
    if (message.command === 'preview') {
      resultLoading = false;
      diagramMode = diagramModeFromView(message.state.view);
      query = message.state.query;
      queryParameters = message.state.parameters ?? {};
      deploymentEnvironment = message.state.environment;
      if (message.state.error === undefined) {
        svg = message.state.svg;
        queryResult = message.state.queryResult;
        diagramNotice = message.state.diagramNotice;
        dot = message.state.dot;
      } else if (svg === undefined && queryResult === undefined && diagramNotice === undefined) {
        diagramNotice = message.state.diagramNotice;
      }
      renderError = message.state.error;
      quickActionMetadata = message.state.quickActionMetadata ?? {};
      flowDiagrams = message.state.flowDiagrams ?? [];
      infrastructureFlowImpacts = message.state.infrastructureFlowImpacts ?? {};
      return;
    }
    if (message.command === 'diagnostics') {
      diagnostics = message.diagnostics;
      updateSymbols(currentSymbols);
      applyDiagnostics();
      return;
    }
    if (message.command === 'queryScope') {
      queryScope = message.state;
      versioningAvailable = message.versioningAvailable ?? versioningAvailable;
      queryScopeWidgets?.refresh();
      return;
    }
    if (message.command === 'completionResult') {
      completionResolvers.get(message.requestId)?.({
        items: message.items,
        replacementStartOffset: message.replacementStartOffset ?? 0,
        replacementEndOffset: message.replacementEndOffset ?? 0,
        ...(message.isIncomplete === undefined ? {} : { isIncomplete: message.isIncomplete })
      });
      completionResolvers.delete(message.requestId);
      return;
    }
    if (message.command === 'clipboardText') {
      pasteClipboardText(message.requestId, message.text);
      return;
    }
    if (message.command === 'exportPng') {
      void exportPng(message.svg, vscode);
      return;
    }
    if (message.command === 'findPathMode') {
      findPathMode = message.state;
      return;
    }
    if (message.command === 'isolateMode') {
      isolateMode = message.state;
      return;
    }
    if (message.command === 'deploymentMode') {
      deploymentMode = message.state;
      return;
    }
    if (message.command === 'diagramDiffPicker') {
      diffPickerState = message.state;
      return;
    }
    if (message.command === 'diagramDiffMode') {
      diffMode = message.state;
      return;
    }
    if (message.command === 'reveal') {
      revealPosition(message.line, message.column);
    }
  }

  function applySource(value: string): void {
    if (model === undefined || model.getValue() === value) {
      return;
    }
    suppressEditorChange = true;
    model.setValue(value);
    suppressEditorChange = false;
  }

  function revealPosition(line: number, column: number): void {
    pendingReveal = { line, column };
    flushPendingReveal();
  }

  function flushPendingReveal(): void {
    if (editor === undefined || model === undefined || pendingReveal === undefined) {
      return;
    }
    const position = {
      lineNumber: Math.max(1, Math.min(pendingReveal.line, model.getLineCount())),
      column: Math.max(1, pendingReveal.column)
    };
    pendingReveal = undefined;
    editor.setPosition(position);
    editor.revealPositionInCenterIfOutsideViewport(position);
    editor.focus();
  }

  function updateSymbols(symbols: LanguageSnapshot): void {
    if (tokenVocabulary === undefined) {
      return;
    }
    if (editorLanguage() === 'insight') {
      refreshInsightTokenVocabulary(tokenVocabulary, symbols, [source]);
    }
    if (monaco !== undefined && model !== undefined) {
      monaco.editor.setModelLanguage(model, editorLanguage());
      semanticTokensProvider?.refresh();
      editor?.render(true);
    }
  }

  function editorLanguage(): 'insight' | 'archinsight-query' {
    return fileName.toLocaleLowerCase().endsWith('.aiq') || sourceName.toLocaleLowerCase().endsWith('.aiq')
      ? 'archinsight-query'
      : 'insight';
  }

  function applyDiagnostics(): void {
    if (monaco === undefined || model === undefined) {
      return;
    }
    monaco.editor.setModelMarkers(
      model,
      'archinsight',
      diagnostics.filter((diagnostic) => diagnostic.sourceName === sourceName).map((diagnostic) => ({
        message: diagnostic.message,
        severity: markerSeverity(diagnostic),
        startLineNumber: diagnostic.line ?? 1,
        startColumn: diagnostic.column ?? 1,
        endLineNumber: diagnostic.endLine ?? diagnostic.line ?? 1,
        endColumn: diagnostic.endColumn ?? Math.max((diagnostic.column ?? 1) + 1, 2),
        code: diagnostic.code
      }))
    );
  }

  function markerSeverity(diagnostic: Diagnostic): Monaco.MarkerSeverity {
    if (monaco === undefined) {
      return 8 as Monaco.MarkerSeverity;
    }
    const level = diagnosticLevel(diagnostic);
    if (level === 'ERROR') {
      return monaco.MarkerSeverity.Error;
    }
    if (level === 'WARNING') {
      return monaco.MarkerSeverity.Warning;
    }
    return monaco.MarkerSeverity.Info;
  }

  function diagnosticLevel(diagnostic: Diagnostic): MessageView['level'] {
    if (diagnostic.level === 'WARNING') {
      return 'WARNING';
    }
    if (diagnostic.level === 'NOTE') {
      return 'NOTE';
    }
    return 'ERROR';
  }

  function hasErrors(items: readonly Diagnostic[]): boolean {
    return items.some((diagnostic) => diagnosticLevel(diagnostic) === 'ERROR');
  }

  function scheduleSourceChange(value: string): void {
    if (readOnly) {
      return;
    }
    if (sourceChangeTimer !== undefined) {
      clearTimeout(sourceChangeTimer);
    }
    sourceChangeTimer = setTimeout(() => {
      vscode.postMessage({ command: 'sourceChanged', source: value });
    }, 180);
  }

  function handleClipboardKeydown(event: KeyboardEvent): void {
    if (editor === undefined || !editor.hasTextFocus()) {
      return;
    }
    if (isCopyShortcut(event)) {
      event.preventDefault();
      event.stopPropagation();
      copySelection();
      return;
    }
    if (isCutShortcut(event)) {
      event.preventDefault();
      event.stopPropagation();
      if (!readOnly) {
        cutSelection();
      }
      return;
    }
    if (!isPasteShortcut(event)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (readOnly) {
      return;
    }
    const requestId = ++clipboardRequestId;
    pendingClipboardRequests.add(requestId);
    vscode.postMessage({ command: 'clipboardRead', requestId });
  }

  function isPasteShortcut(event: KeyboardEvent): boolean {
    const key = event.key.toLocaleLowerCase();
    return ((event.metaKey || event.ctrlKey) && !event.altKey && key === 'v')
      || (event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey && key === 'insert');
  }

  function isCopyShortcut(event: KeyboardEvent): boolean {
    const key = event.key.toLocaleLowerCase();
    return ((event.metaKey || event.ctrlKey) && !event.altKey && key === 'c')
      || (event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey && key === 'insert');
  }

  function isCutShortcut(event: KeyboardEvent): boolean {
    const key = event.key.toLocaleLowerCase();
    return ((event.metaKey || event.ctrlKey) && !event.altKey && key === 'x')
      || (event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey && key === 'delete');
  }

  function copySelection(): void {
    const text = selectedTextForClipboard();
    if (text.length > 0) {
      vscode.postMessage({ command: 'clipboardWrite', text });
    }
  }

  function cutSelection(): void {
    if (editor === undefined || model === undefined || monaco === undefined) {
      return;
    }
    const ranges = selectedRangesForClipboard();
    if (ranges.length === 0) {
      return;
    }
    const text = textForRanges(ranges);
    if (text.length === 0) {
      return;
    }
    vscode.postMessage({ command: 'clipboardWrite', text });
    editor.pushUndoStop();
    editor.executeEdits('keyboard', ranges.map((range) => ({ range, text: '', forceMoveMarkers: true })));
    editor.pushUndoStop();
  }

  function selectedTextForClipboard(): string {
    if (model === undefined) {
      return '';
    }
    return textForRanges(selectedRangesForClipboard());
  }

  function selectedRangesForClipboard(): Monaco.Range[] {
    if (editor === undefined || model === undefined || monaco === undefined) {
      return [];
    }
    const selections = editor.getSelections();
    if (selections === null || selections.length === 0) {
      return [];
    }
    return selections.map((selection) => selection.isEmpty()
      ? currentLineCutRange(selection.positionLineNumber)
      : selection);
  }

  function textForRanges(ranges: Monaco.Range[]): string {
    if (model === undefined) {
      return '';
    }
    return ranges.map((range) => model.getValueInRange(range)).join(model.getEOL());
  }

  function currentLineCutRange(lineNumber: number): Monaco.Range {
    if (model === undefined || monaco === undefined) {
      throw new Error('Monaco editor is not initialized');
    }
    if (lineNumber < model.getLineCount()) {
      return new monaco.Range(lineNumber, 1, lineNumber + 1, 1);
    }
    return new monaco.Range(lineNumber, 1, lineNumber, model.getLineMaxColumn(lineNumber));
  }

  function pasteClipboardText(requestId: number, text: string): void {
    if (!pendingClipboardRequests.delete(requestId) || editor === undefined || text.length === 0) {
      return;
    }
    editor.focus();
    editor.trigger('keyboard', 'paste', {
      text,
      pasteOnNewLine: false,
      multicursorText: null,
      mode: null
    });
  }

  function selectDiagramMode(mode: DiagramMode): void {
    if (diagramModeDefinition(mode).environment === 'single-relevant') {
      vscode.postMessage({ command: 'selectDeploymentEnvironment' });
      return;
    }
    diagramMode = mode;
    query = viewQueries[viewFromDiagramMode(mode)];
    queryParameters = {};
    postRender();
  }

  function updateQuery(value: string): void {
    query = value;
    diagramMode = diagramModeForQuery(value) ?? diagramMode;
    postRender();
  }

  function postRender(): void {
    resultLoading = true;
    queryResult = undefined;
    const required = new Set(queryVariableOccurrences(query).map((item) => item.name).filter((name) => name !== 'context' && name !== 'tab'));
    queryParameters = Object.fromEntries(Object.entries(queryParameters).filter(([name]) => required.has(name)));
    vscode.postMessage({ command: 'render', view: viewFromDiagramMode(diagramMode), query, parameters: queryParameters });
  }

  function cancelResult(): void {
    resultLoading = false;
    vscode.postMessage({ command: 'cancel' });
  }

  function updateQueryParameter(name: string, value: import('@insight/language').QueryParameterValue | undefined): void {
    const next = { ...queryParameters };
    if (value === undefined) delete next[name];
    else next[name] = value;
    queryParameters = next;
    postRender();
  }

  function refresh(): void {
    vscode.postMessage({ command: 'refresh' });
  }

  async function download(kind: 'source' | 'svg' | 'png' | 'html' | 'dot' | 'csv' | 'json'): Promise<void> {
    if (kind === 'html') {
      const artifact = displayedDiagramArtifact;
      const diagramSvg = artifact?.svg ?? svg;
      if (diagramSvg === undefined) return;
      const safeSvg = sanitizeSvg(diagramSvg);
      if (safeSvg === undefined) return;
      const sequenceFlow = artifact?.sequenceFlow;
      const bundledFlows = sequenceFlow === undefined || flowDiagrams.some((flow) => flow.id === sequenceFlow.id)
        ? flowDiagrams
        : [...flowDiagrams, sequenceFlow];
      const html = await createHtmlDiagramBundle({
        title: sequenceFlow?.title ?? (sourceName || fileName || 'ArchInsight diagram'),
        svg: safeSvg,
        theme: renderThemeForBodyClasses(document.body.classList),
        kind: sequenceFlow === undefined ? 'graph' : 'flow-sequence',
        sourceIdentity: sourceName || fileName || undefined,
        scope: {
          view: diagramMode,
          environment: deploymentEnvironment,
        },
        flowDiagrams: bundledFlows,
        activeFlowId: sequenceFlow?.id,
      });
      vscode.postMessage({
        command: 'download',
        kind,
        diagram: { fileName: artifact?.fileName ?? fileName, svg: safeSvg, html },
      });
      return;
    }
    const diagram = (kind === 'svg' || kind === 'png') && displayedDiagramArtifact?.svg !== undefined
      ? { fileName: displayedDiagramArtifact.fileName, svg: displayedDiagramArtifact.svg }
      : undefined;
    vscode.postMessage({ command: 'download', kind, ...(diagram === undefined ? {} : { diagram }) });
  }

  function openDeclaration(declaration: SourceLocation): void {
    if (!declarationNavigationAvailable) return;
    vscode.postMessage({ command: 'openDeclaration', declaration });
  }

  function diagramQuickAction(
    action: DiagramQuickActionId,
    elementId: string,
    anchor: DiagramQuickActionAnchor | undefined = undefined
  ): void {
    if (action === 'diff') {
      diffPickerAnchor = anchor;
      const metadata = diagramElementMetadata(quickActionMetadata, elementId);
      const source = metadata === undefined ? undefined : diagramDiffDeclarationSource(metadata);
      if (source !== undefined) diffPickerState = { status: 'loading', source, elementId };
    }
    vscode.postMessage({ command: 'diagramQuickAction', action, elementId });
  }

  function selectDiffRevision(side: 'before' | 'after', revision: string): void {
    diffPickerState = selectDiagramDiffRevision(diffPickerState, side, revision);
  }

  function compareDiff(): void {
    if (diffPickerState.status !== 'ready' || diffPickerState.before === undefined) return;
    vscode.postMessage({
      command: 'compareDiagramDiff',
      before: diffPickerState.before,
      after: diffPickerState.after,
      elementId: diffPickerState.elementId
    });
    diffPickerState = { status: 'loading', source: diffPickerState.source, elementId: diffPickerState.elementId };
  }

  function closeDiffPicker(): void {
    vscode.postMessage({ command: 'cancelDiagramDiffPicker' });
    diffPickerState = closedDiagramDiffPicker;
    diffPickerAnchor = undefined;
  }

  function cancelDiff(): void {
    vscode.postMessage({ command: 'cancelDiagramDiff' });
  }

  function selectPathTarget(elementId: string): void {
    vscode.postMessage({ command: 'selectPathTarget', elementId });
  }

  function cancelFindPath(): void {
    vscode.postMessage({ command: 'cancelFindPath' });
  }

  function backQuickAction(): void {
    vscode.postMessage({ command: 'backQuickAction' });
  }

  function closeQuickActions(): void {
    vscode.postMessage({ command: 'closeQuickActions' });
  }

  function reverseFindPath(): void {
    vscode.postMessage({ command: 'reverseFindPath' });
  }

  function toggleQuery(): void {
    vscode.postMessage({ command: 'editQuery', view: viewFromDiagramMode(diagramMode), query });
  }

  function zoomDiagram(step: number): void {
    diagramScale = clamp(diagramScale + step, minDiagramScale, maxDiagramScale);
    diagramFit = false;
  }

  function setDiagramScale(scale: number): void {
    diagramScale = clamp(scale, minDiagramScale, maxDiagramScale);
    diagramFit = false;
  }

  function fitDiagram(): void {
    diagramFit = true;
  }

  function actualSize(): void {
    diagramScale = 1;
    diagramFit = false;
  }

  function panelMessages(currentDiagnostics: Diagnostic[], error: string | undefined): MessageView[] {
    const result = currentDiagnostics
      .filter((diagnostic) => diagnostic.sourceName === sourceName)
      .map((diagnostic, index) => ({
        id: `diagnostic-${index}-${diagnostic.code ?? ''}-${diagnostic.line ?? 0}-${diagnostic.column ?? 0}`,
        level: diagnosticLevel(diagnostic),
        source: diagnostic.sourceName,
        position: diagnostic.line === undefined ? undefined : `${diagnostic.line}:${diagnostic.column ?? 1}`,
        message: diagnostic.message
      }));
    if (error !== undefined) {
      result.push({
        id: 'render-error',
        level: 'ERROR',
        source: fileName,
        message: error
      });
    }
    return result;
  }

  function diagramModeFromView(view: DiagramView): DiagramMode {
    return view === 'no-filter' ? 'default' : view;
  }

  function viewFromDiagramMode(mode: DiagramMode): DiagramView {
    return mode === 'default' ? 'no-filter' : mode;
  }

  function editorTheme(): string {
    return renderThemeForBodyClasses(document.body.classList) === 'light' ? insightLightTheme : insightDarkTheme;
  }

  function observeThemeChanges(monacoInstance: typeof Monaco): void {
    themeObserver?.disconnect();
    themeObserver = new MutationObserver(() => {
      monacoInstance.editor.setTheme(editorTheme());
    });
    themeObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  }

  function completionItemKind(monacoInstance: typeof Monaco, item: CompletionItem): Monaco.languages.CompletionItemKind {
    switch (item.kind) {
      case 'KEYWORD':
        return monacoInstance.languages.CompletionItemKind.Keyword;
      case 'TYPE':
        return monacoInstance.languages.CompletionItemKind.Class;
      case 'CONSTRUCTOR':
        return monacoInstance.languages.CompletionItemKind.Constructor;
      case 'OPERATOR':
        return monacoInstance.languages.CompletionItemKind.Operator;
      case 'ATTRIBUTE':
        return monacoInstance.languages.CompletionItemKind.Property;
      case 'IDENTIFIER':
        return item.imported === true
          ? monacoInstance.languages.CompletionItemKind.Reference
          : monacoInstance.languages.CompletionItemKind.Variable;
      case 'ENUM_VALUE':
        return monacoInstance.languages.CompletionItemKind.EnumMember;
      case 'ANNOTATION':
        return monacoInstance.languages.CompletionItemKind.Function;
      case 'NEWLINE':
        return monacoInstance.languages.CompletionItemKind.Snippet;
    }
  }

  function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
  }
</script>

<WorkspaceEditor
  active={true}
  activeSourceIdentity={sourceName}
  {svg}
  {diagramNotice}
  {queryResult}
  {resultLoading}
  {quickActionMetadata}
  {flowDiagrams}
  {infrastructureFlowImpacts}
  {findPathMode}
  {isolateMode}
  {deploymentMode}
  {versioningAvailable}
  {declarationNavigationAvailable}
  {diffPickerState}
  {diffPickerAnchor}
  {diffMode}
  {diagramMode}
  {deploymentEnvironment}
  {query}
  {queryParameters}
  {queryVisible}
  queryDocument={editorLanguage() === 'archinsight-query'}
  {queryPanelHeight}
  {viewMode}
  {diagramScale}
  {diagramFit}
  {editorSplitRatio}
  {messages}
  messagesVisible={false}
  showMessagesPanel={false}
  {workAreaStyle}
  bind:editorHost
  bind:messagesPanel
  refreshDisabled={false}
  onSelectDiagramMode={selectDiagramMode}
  onToggleQuery={toggleQuery}
  onQueryChange={updateQuery}
  onQueryParameterChange={updateQueryParameter}
  onCancelResult={cancelResult}
  onQueryPanelHeightChange={(height) => queryPanelHeight = height}
  onZoomIn={() => zoomDiagram(0.06)}
  onZoomOut={() => zoomDiagram(-0.06)}
  onFitDiagram={fitDiagram}
  onActualSize={actualSize}
  onSelectViewMode={(mode) => viewMode = mode}
  onRefresh={refresh}
  onEditorSplitRatioChange={(ratio) => editorSplitRatio = ratio}
  onDiagramVisibleScaleChange={(scale) => diagramScale = scale}
  onDiagramScaleChange={setDiagramScale}
  onOpenDeclaration={openDeclaration}
  onDisplayedDiagramArtifactChange={(artifact) => displayedDiagramArtifact = artifact}
  onDiagramQuickAction={diagramQuickAction}
  onSelectPathTarget={selectPathTarget}
  onCancelFindPath={cancelFindPath}
  onBackQuickAction={backQuickAction}
  onCloseQuickActions={closeQuickActions}
  onSelectDiffRevision={selectDiffRevision}
  onCompareDiff={compareDiff}
  onCloseDiffPicker={closeDiffPicker}
  onCancelDiff={cancelDiff}
  onReverseFindPath={reverseFindPath}
  onBeginMessagesResize={() => {}}
>
  <VscodeDownloadActions
    slot="leading-actions"
    onDownloadSource={() => void download('source')}
    onDownloadSvg={() => void download('svg')}
    onDownloadPng={() => void download('png')}
    onDownloadHtml={() => void download('html')}
    onDownloadDot={() => void download('dot')}
    onDownloadCsv={() => void download('csv')}
    onDownloadJson={() => void download('json')}
    canDownloadSvg={canDownloadDiagram}
    canDownloadPng={canDownloadDiagram}
    canDownloadHtml={canDownloadDiagram}
    canDownloadDot={displayedDiagramArtifact === undefined && dot !== undefined && renderError === undefined}
    tableResult={queryResult !== undefined}
  />
</WorkspaceEditor>
