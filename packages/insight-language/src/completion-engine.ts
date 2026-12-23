import type {
  AttributeDefinition,
  CompletionItem,
  CompletionRequest,
  CompletionResult,
  CompletionScope,
  InsightSyntaxProvider,
  SyntaxContext,
  ElementFrame,
  VisibleIdentifier,
} from "./contracts.js";
import { lineContextAt, type LineContext } from "./line-context.js";
import { tokenizeInsightSource, tokenName, tokenStart, tokenStop, tokenType } from "./parser-facade.js";
import { CONTEXT, EDGE, NOTHING, PROJECTION_TERM, TYPE_SLOT_REFERENCE, TypeSystem } from "./type-system.js";
import { ATTRIBUTE_CAPABILITIES, OPERATOR_CAPABILITIES, TYPE_CAPABILITIES } from "./semantic-capabilities.js";
import { deploymentSlotAttributes } from "./deployment-slot-schema.js";
import { searchTechnologyIcons } from "@archinsight/icons";

const PRESENTATION_FIELDS = ["header", "subtitle", "body"];
const PRESENTATION_SECTIONS = ["light", "dark", "externalLight", "externalDark", "graphviz"];
const PROJECTION_ENDPOINTS = ["$from", "$to", "$this"];
const PRESENTATION_SECTION_PROPERTIES = [
  "fill",
  "stroke",
  "text",
  "bgcolor",
  "shape",
  "style",
  "width",
  "height",
  "rankdir",
  "overlap",
  "newrank",
  "nodesep",
  "ranksep",
  "splines",
  "labelloc",
  "minlen",
  "fontsize",
  "penwidth",
];

export class CompletionEngine {
  constructor(private readonly syntaxProvider: InsightSyntaxProvider) {
  }

  complete(request: CompletionRequest): CompletionResult {
    const offset = Math.max(0, Math.min(request.cursorOffset, request.source.length));
    const originalLine = lineContextAt(request.source, offset);
    const iconValue = iconValueCompletion(request.source, offset);
    if (iconValue !== undefined) {
      const matches = searchTechnologyIcons(iconValue.query, 51);
      const normalizedIconQuery = iconValue.query.trim().toLocaleLowerCase("en-US");
      const noneItems = (normalizedIconQuery.length === 0 || "none".startsWith(normalizedIconQuery))
        ? [{
          label: "none",
          insertText: "none",
          kind: "ENUM_VALUE" as const,
          typeName: "TechnologyIcon",
          documentation: { header: "None", subtitle: "Disable automatic technology icon" },
        }]
        : [];
      const items = [
        ...noneItems,
        ...matches.map((entry) => ({
          label: entry.id,
          insertText: entry.id,
          kind: "ENUM_VALUE" as const,
          typeName: "TechnologyIcon",
          iconId: entry.id,
          documentation: { header: entry.label, subtitle: `Devicon ${entry.variant}` },
        })),
      ];
      return {
        items: items.slice(0, 50),
        expectedTokens: new Set(["ANNOTATION_VALUE"]),
        ruleStack: ["annotation", "annotationParameters"],
        replacementStartOffset: iconValue.start,
        replacementEndOffset: iconValue.end,
        isIncomplete: true,
      };
    }
    const normalized = shouldNormalizeCurrentWord(request.source, offset, originalLine)
      ? sourceWithoutReplacementWord(request.source, originalLine)
      : { source: request.source, cursorOffset: offset };
    const line = lineContextAt(normalized.source, normalized.cursorOffset);
    const typeSystem = new TypeSystem(request.snapshot);
    // Parse the binding while the owner identifier is still incomplete. This
    // keeps parser recovery inside the deployment list at every nesting depth.
    const qualifier = /^(\S+)\s+\S+\s+(from\s+)$/.exec(line.contentBeforeCursor.trimStart());
    const editingShareOwner = qualifier && request.snapshot.operators.some((op) =>
      op.spelling === qualifier[1] && typeSystem.operatorHasCapability(op, OPERATOR_CAPABILITIES.deploymentShare));
    const scopeOffset = normalized.cursorOffset - (editingShareOwner ? qualifier[2]!.length : 0);
    const parsed = this.syntaxProvider.parse({
      ...request,
      source: normalized.source.slice(0, scopeOffset) + normalized.source.slice(normalized.cursorOffset),
      cursorOffset: scopeOffset,
    });
    const visibleTypes = new Set([...typeSystem.declaredTypes(), ...parsed.context.visibleTypes]);

    const anonymousImportContexts = anonymousImportContextItems(line, typeSystem, parsed.context);
    const routeItems = deploymentBindingItems(line, typeSystem, parsed.context) ?? wireRouteQualifierItems(line, typeSystem, parsed.context);
    const items = routeItems !== undefined ? routeItems : anonymousImportContexts !== undefined
      ? anonymousImportContexts
      : expectsContextReference(parsed.syntax)
      ? contextReferenceItems(parsed.context)
      : parsed.context.mode === "ambiguous"
      ? ambiguousTopLevelItems(line, visibleTypes, typeSystem)
      : parsed.context.mode === "definition"
        ? definitionItems(line, parsed.syntax, visibleTypes, typeSystem)
        : parsed.context.mode === "flow"
          ? flowItems(line, parsed.syntax, typeSystem, parsed.context)
          : architectureItems(line, parsed.syntax, typeSystem, parsed.context);

    return {
      items: sortAndFilter(items, originalLine.replacementPrefix),
      expectedTokens: parsed.syntax.expectedTokenNames,
      ruleStack: parsed.syntax.ruleStack,
      replacementStartOffset: originalLine.replacementStartOffset,
      replacementEndOffset: originalLine.replacementEndOffset,
    };
  }
}

function sourceWithoutReplacementWord(
  source: string,
  line: LineContext,
): { readonly source: string; readonly cursorOffset: number } {
  if (line.replacementStartOffset === line.replacementEndOffset) {
    return { source, cursorOffset: line.replacementStartOffset };
  }
  return {
    source: source.slice(0, line.replacementStartOffset) + source.slice(line.replacementEndOffset),
    cursorOffset: line.replacementStartOffset,
  };
}

function shouldNormalizeCurrentWord(source: string, offset: number, line: LineContext): boolean {
  if (!line.shouldNormalizeCurrentWord) {
    return false;
  }
  return currentTokenType(source, offset, line.replacementStartOffset, line.replacementEndOffset) !== "TEXT";
}

function ambiguousTopLevelItems(
  line: LineContext,
  visibleTypes: ReadonlySet<string>,
  typeSystem: TypeSystem,
): CompletionItem[] {
  return [keyword("context "), keyword("environment "), keyword("flow "), ...definitionItems(line, emptySyntax(), visibleTypes, typeSystem)];
}

function definitionItems(
  line: LineContext,
  syntax: SyntaxContext,
  visibleTypes: ReadonlySet<string>,
  typeSystem: TypeSystem,
): CompletionItem[] {
  if (expectsPresentationName(syntax)) {
    return [...visibleTypes].map((name) => type(`${name} `, typeSystem));
  }
  if (expectsPresentationFieldValue(syntax)) {
    const presentationName = syntax.activePresentationName;
    if (presentationName === undefined) {
      return [];
    }
    return [...typeSystem.attributes(presentationName).values()]
      .filter((attribute) => attribute.name !== "_")
      .map((attribute) => identifierItem({ label: attribute.name, type: attributeTypeName(attribute) }));
  }
  if (expectsPresentationSectionProperty(line, syntax)) {
    return PRESENTATION_SECTION_PROPERTIES.map((property) => attributeItem(`${property} = `));
  }
  if (expectsPresentationBodyItem(line, syntax)) {
    return [
      ...PRESENTATION_FIELDS.map((field) => attributeItem(`${field} = `)),
      ...PRESENTATION_SECTIONS.map((section) => keyword(`${section}\n${" ".repeat((line.indentLevel + 1) * 4)}`)),
    ];
  }
  if (line.indentLevel > 0 && expectsBodyItem(syntax)) {
    return [
      keyword("constructor "),
      keyword("required "),
      type("List of ", typeSystem),
      type("Text ", typeSystem),
      ...[...visibleTypes].map((name) => type(`${name} `, typeSystem)),
    ];
  }
  if (line.hasOnlyIndentBeforeCursor) {
    return [
      keyword("define type "),
      keyword("define abstract type "),
      keyword("define operator "),
      keyword("define enum of "),
      keyword("define presentation "),
      keyword("extend type "),
      keyword("extend enum of "),
      keyword("extend presentation "),
    ];
  }
  if (syntax.previousToken?.type === "DEFINE") {
    return [keyword("type "), keyword("abstract type "), keyword("operator "), keyword("enum of "), keyword("presentation ")];
  }
  if (syntax.previousToken?.type === "ABSTRACT" && syntax.previousPreviousToken?.type === "DEFINE") {
    return [keyword("type ")];
  }
  if (syntax.previousToken?.type === "EXTEND") {
    return [keyword("type "), keyword("enum of "), keyword("presentation ")];
  }
  if (expectsTypeReference(syntax)) {
    return [
      type("List of ", typeSystem),
      type("Text ", typeSystem),
      ...[...visibleTypes].map((name) => type(`${name} `, typeSystem)),
    ];
  }
  return [];
}

function flowItems(
  line: LineContext,
  syntax: SyntaxContext,
  typeSystem: TypeSystem,
  context: CompletionScope,
): CompletionItem[] {
  const bindingItems = flowBindingItems(line, context);
  if (bindingItems !== undefined) return bindingItems;
  if (line.hasOnlyIndentBeforeCursor && isFlowConditionBranchPosition(line, syntax)) {
    return [keyword("if = "), keyword("elseIf = "), keyword("else\n")];
  }
  if (line.hasOnlyIndentBeforeCursor && rule(syntax, "flowBody")) {
    return flowBodyItems(context);
  }
  if (line.indentLevel > 0) {
    const owner = nearestFrame(context, line.indentLevel)?.frame;
    if (owner !== undefined) {
      return architectureItems(line, syntax, typeSystem, context);
    }
    if (line.hasOnlyIndentBeforeCursor) {
      return scalarAttributeItems(typeSystem, "Flow", new Set());
    }
    return [];
  }

  const words = line.contentBeforeCursor.trim().split(/\s+/).filter((word) => word.length > 0);
  if (words.length === 0) {
    return uniqueByInsertText([
      keyword("import "),
      keyword("bind "),
      ...flowBodyItems(context),
      ...typeSystem.constructorsForExpectedType("Element")
        .filter((constructor) => typeSystem.typeHasCapability(constructor.ownerType, TYPE_CAPABILITIES.flowParticipant))
        .map((constructor) => constructorItem(`${constructor.spelling} `, constructor.ownerType)),
      ...[...context.visibleIdentifiers.values()].map(identifierItem),
    ]);
  }

  const source = context.visibleIdentifiers.get(words[0]!);
  if (source?.type === undefined) {
    return architectureItems(line, syntax, typeSystem, context);
  }
  if (words.length === 1) {
    return flowOperatorItems(typeSystem, source.type);
  }
  if (words.length === 2) {
    const normalizedOperator = normalizeFlowOperator(words[1]!);
    return flowOperatorTargets(typeSystem, context, source.type, normalizedOperator);
  }
  return [];
}

function flowBindingItems(line: LineContext, context: CompletionScope): CompletionItem[] | undefined {
  const content = line.contentBeforeCursor.trimStart();
  if (!content.startsWith("bind") || (content.length > 4 && !/\s/.test(content[4]!))) return undefined;
  const words = content.trim().split(/\s+/).filter(Boolean);
  const trailingSpace = /\s$/.test(content);
  const providers = [...context.visibleIdentifiers.values()]
    .filter((identifier) => identifier.imported === true && (identifier.deploymentUseNames?.length ?? 0) > 0);
  const selectorItems = () => uniqueByInsertText(providers.flatMap((provider) =>
    provider.deploymentUseNames!.map((label) => identifierItem({ label }))));
  if (words.length === 1 || (words.length === 2 && !trailingSpace)) return selectorItems();
  if (words.length === 2) return [keyword("from ")];
  if (words.length === 3 && words[2] === "from") {
    return uniqueByInsertText(providers
      .filter((provider) => provider.deploymentUseNames!.includes(words[1]!))
      .map(identifierItem));
  }
  if (words.length === 4 && words[2] === "from") {
    return trailingSpace ? [keyword("as ")] : uniqueByInsertText(providers
      .filter((provider) => provider.deploymentUseNames!.includes(words[1]!))
      .map(identifierItem));
  }
  return [];
}

function isFlowConditionBranchPosition(line: LineContext, syntax: SyntaxContext): boolean {
  const bodyIndex = syntax.ruleStack.indexOf("flowConditionBody");
  if (bodyIndex < 0) return false;
  const conditionIndex = syntax.ruleStack.indexOf("flowCondition", bodyIndex + 1);
  if (conditionIndex < 0) return false;
  const ancestorBodyCount = syntax.ruleStack.slice(conditionIndex + 1)
    .filter((name) => name === "flowBody").length;
  return line.indentLevel === ancestorBodyCount + 1;
}

function flowBodyItems(context: CompletionScope): CompletionItem[] {
  return uniqueByInsertText([
    keyword("group = "),
    keyword("loop = "),
    keyword("condition\n"),
    keyword("ref "),
    ...[...context.visibleIdentifiers.values()].map(identifierItem),
  ]);
}

function flowOperatorItems(typeSystem: TypeSystem, sourceType: string): CompletionItem[] {
  const operators = typeSystem.operatorConstructorsFrom(sourceType, EDGE)
    .filter((operator) => typeSystem.isAssignable(operator.ownerType, "Wire"));
  return uniqueByInsertText(operators.flatMap((operator) => [
    operatorItem(`${operator.spelling} `, operator.ownerType),
    ...(operator.spelling === "->"
      ? [operatorItem("<- ", operator.ownerType)]
      : operator.spelling === "~>"
        ? [operatorItem("<~ ", operator.ownerType)]
        : []),
  ]));
}

function flowOperatorTargets(
  typeSystem: TypeSystem,
  context: CompletionScope,
  sourceType: string,
  operatorSpelling: string,
): CompletionItem[] {
  const operators = typeSystem.operatorConstructorsFrom(sourceType, EDGE)
    .filter((operator) => typeSystem.isAssignable(operator.ownerType, "Wire"))
    .filter((operator) => operator.spelling === operatorSpelling);
  return uniqueByInsertText(operators.flatMap((operator) =>
    visibleIdentifierItemsForType(typeSystem, context, operator.targetType)));
}

function normalizeFlowOperator(operator: string): string {
  return operator === "<-" ? "->" : operator === "<~" ? "~>" : operator;
}

function scalarAttributeItems(
  typeSystem: TypeSystem,
  ownerType: string,
  assigned: ReadonlySet<string>,
): CompletionItem[] {
  return [...typeSystem.attributes(ownerType).values()]
    .filter((attribute) => attribute.name !== "_" && !assigned.has(attribute.name))
    .filter((attribute) => !typeSystem.isNestedAttribute(attribute))
    .map((attribute) => attributeItem(`${attribute.name} = `, attributeTypeName(attribute)));
}

function projectionDefinitionItems(
  line: LineContext,
  syntax: SyntaxContext,
  typeSystem: TypeSystem,
  context: CompletionScope,
): CompletionItem[] | undefined {
  const relationList = currentRelationEdgeList(typeSystem, context, line.indentLevel);
  if (relationList === undefined) {
    return undefined;
  }
  if (isProjectionRuleBodyAttributePosition(line, syntax, relationList.indent)) {
    return projectionRelationAttributeItems(typeSystem, relationList?.expectedType);
  }
  const words = line.contentBeforeCursor.trim().split(/\s+/).filter((word) => word.length > 0);
  const positionalItems = projectionItemsForWords(words, syntax, typeSystem, context, relationList);
  if (positionalItems !== undefined) {
    return positionalItems;
  }
  return undefined;
}

function currentRelationEdgeList(
  typeSystem: TypeSystem,
  context: CompletionScope,
  indent: number,
): { readonly expectedType: string; readonly ownerType: string; readonly indent: number } | undefined {
  const expectedTypeOf = (list: CompletionScope["lists"][number]) => {
    const attribute = typeSystem.attribute(list.ownerType, list.attribute);
    if (attribute === undefined) return undefined;
    if (!attribute.list && typeSystem.typeHasCapability(attribute.type, TYPE_CAPABILITIES.projection)) {
      return typeSystem.anonymousListAttribute(attribute.type)?.listElementType;
    }
    if (["outbound", "transit", "inbound", "projection"].includes(list.attribute)
      || (list.attribute === "_" && typeSystem.typeHasCapability(list.ownerType, TYPE_CAPABILITIES.projection))) {
      return attribute.listElementType;
    }
    return undefined;
  };
  const list = currentList(context, indent) ?? context.lists
    .filter((candidate) => candidate.indent < indent && expectedTypeOf(candidate) !== undefined)
    .sort((left, right) => right.indent - left.indent)[0];
  if (list === undefined) return undefined;
  const expectedType = expectedTypeOf(list);
  return expectedType !== undefined && typeSystem.relationOperatorConstructors(expectedType).length > 0
    ? { expectedType, ownerType: list.ownerType, indent: list.indent }
    : undefined;
}

function isProjectionRuleBodyAttributePosition(
  line: LineContext,
  syntax: SyntaxContext,
  listIndent: number,
): boolean {
  return line.hasOnlyIndentBeforeCursor && line.indentLevel >= 3
    && (rule(syntax, "relationInvocation") || (line.indentLevel >= listIndent + 2 && rule(syntax, "objectDeclaration")));
}

function projectionItemsForWords(
  words: readonly string[],
  syntax: SyntaxContext,
  typeSystem: TypeSystem,
  context: CompletionScope,
  relationList: { readonly expectedType: string; readonly ownerType: string } | undefined,
): CompletionItem[] | undefined {
  const expectedInput = relationExpectedInput(words, typeSystem, relationList);
  if (expectedInput === undefined) {
    return undefined;
  }
  return relationExpectedInputItems(expectedInput, syntax, typeSystem, context, relationList);
}

type RelationExpectedInput =
  | { readonly kind: "term"; readonly expectedType: string }
  | { readonly kind: "operator"; readonly expectedType?: string };

function relationExpectedInput(
  words: readonly string[],
  typeSystem: TypeSystem,
  relationList: { readonly expectedType: string; readonly ownerType: string } | undefined,
): RelationExpectedInput | undefined {
  if (words.length === 0) return { kind: "term", expectedType: PROJECTION_TERM };
  const operatorIndex = relationTermEnd(words, 0);
  if (words.length === operatorIndex || !projectionOperatorSpellings(typeSystem, relationList?.expectedType).includes(words[operatorIndex] ?? "")) {
    return relationList?.expectedType === undefined
      ? { kind: "operator" }
      : { kind: "operator", expectedType: relationList.expectedType };
  }

  return words.length === operatorIndex + 1
    ? { kind: "term", expectedType: PROJECTION_TERM }
    : undefined;
}

function relationExpectedInputItems(
  input: RelationExpectedInput,
  syntax: SyntaxContext,
  typeSystem: TypeSystem,
  context: CompletionScope,
  relationList: { readonly expectedType: string; readonly ownerType: string } | undefined,
): CompletionItem[] {
  switch (input.kind) {
    case "term":
      return valueItemsForExpectedType(
        typeSystem,
        context,
        input.expectedType,
        { typeSlotTargetTypes: relationList === undefined
          ? []
          : [relationList.ownerType, ...typeSystem.typesWithCapability(TYPE_CAPABILITIES.environment)] },
      );
    case "operator":
      return projectionOperatorItems(typeSystem, input.expectedType);
  }
}

function relationTermEnd(words: readonly string[], start: number): number {
  if (words[start + 1] !== "in") return start + 1;
  return words[start + 3] === "from" ? start + 5 : start + 3;
}

function projectionOperatorItems(typeSystem: TypeSystem, expectedType?: string): CompletionItem[] {
  return typeSystem.relationOperatorConstructors(expectedType)
    .map((operator) => operatorItem(`${operator.spelling} `, operator.ownerType));
}

function projectionOperatorSpellings(typeSystem: TypeSystem, expectedType?: string): string[] {
  return unique(typeSystem.relationOperatorConstructors(expectedType).map((operator) => operator.spelling));
}

function projectionRelationAttributeItems(typeSystem: TypeSystem, expectedType?: string): CompletionItem[] {
  const attributes = typeSystem.relationOperatorConstructors(expectedType)
    .flatMap((operator) => [...typeSystem.attributes(operator.ownerType).values()])
    .filter((attribute) => attribute.list !== true);
  return attributes.map((attribute) => attributeItem(`${attribute.name} = `, attributeTypeName(attribute)));
}

function projectionTermItems(
  typeSystem: TypeSystem,
  context: CompletionScope,
  typeSlotTargetTypes: readonly string[],
): CompletionItem[] {
  const attributeItems = typeSlotTargetTypes.length === 0
    ? []
    : uniqueByInsertText(typeSlotTargetTypes.flatMap((targetType) => projectionSlotAttributeItemsForType(typeSystem, targetType)));
  return [
    ...PROJECTION_ENDPOINTS.map((endpoint) => variableItem(`${endpoint} `)),
    ...attributeItems,
    ...visibleIdentifierItemsForType(typeSystem, context, "Element"),
  ];
}

function projectionSlotAttributeItemsForType(
  typeSystem: TypeSystem,
  targetType: string,
): CompletionItem[] {
  const attributes = new Map([
    ...[targetType, ...typeSystem.descendantTypes(targetType)]
      .flatMap((type) => [...typeSystem.attributes(type).entries()]),
  ]);
  return [...attributes.values()]
    .filter((attribute) => attribute.name !== "_")
    .filter((attribute) => {
      const valueType = referenceAttributeValueType(attribute);
      return valueType !== undefined
        && typeSystem.isAssignable(valueType, "Element")
        && !typeSystem.typeHasCapability(valueType, TYPE_CAPABILITIES.projection);
    })
    .map((attribute) => attributeItem(attribute.name, attributeTypeName(attribute)));
}

function valueItemsForExpectedType(
  typeSystem: TypeSystem,
  context: CompletionScope,
  expectedType: string,
  options: {
    readonly typeSlotTargetTypes?: readonly string[];
    readonly includeConstructors?: boolean;
    readonly includeContextReferences?: boolean;
  } = {},
): CompletionItem[] {
  const result: CompletionItem[] = [
    ...typeSystem.enumValues(expectedType).map((value) => enumValue(value, expectedType)),
    ...visibleIdentifierItemsForType(typeSystem, context, expectedType),
  ];
  if (options.includeConstructors !== false) {
    result.push(...typeSystem.constructorsForExpectedType(expectedType)
      .map((constructor) => constructorItem(`${constructor.spelling} `, constructor.ownerType)));
  }
  if (expectedType === PROJECTION_TERM) {
    result.push(...projectionTermItems(typeSystem, context, options.typeSlotTargetTypes ?? []));
  }
  if (options.includeContextReferences === true) {
    result.push(...contextReferenceItems(context));
  }
  return result;
}

function expectsPresentationName(syntax: SyntaxContext): boolean {
  return rule(syntax, "presentationIdentifier")
    || ((rule(syntax, "definePresentationDeclaration") || rule(syntax, "extendPresentationDeclaration"))
      && syntax.previousToken?.type === "PRESENTATION");
}

function expectsPresentationFieldValue(syntax: SyntaxContext): boolean {
  return (rule(syntax, "textValue") || syntax.previousToken?.type === "EQ")
    && PRESENTATION_FIELDS.includes(syntax.activeAssignmentName ?? "")
    && syntax.activePresentationName !== undefined;
}

function expectsPresentationBodyItem(line: LineContext, syntax: SyntaxContext): boolean {
  return line.indentLevel > 0
    && (rule(syntax, "presentationBodyItem")
      || rule(syntax, "definePresentationDeclaration")
      || rule(syntax, "extendPresentationDeclaration")
      || token(syntax, "TYPE")
      || token(syntax, "OPERATOR")
      || token(syntax, "ENUM")
      || token(syntax, "CONTEXT"));
}

function expectsPresentationSectionProperty(line: LineContext, syntax: SyntaxContext): boolean {
  return line.indentLevel > 1
    && (rule(syntax, "presentationSection")
      || rule(syntax, "presentationAssignment")
      || rule(syntax, "presentationPropertyIdentifier"));
}

function deploymentBindingItems(line: LineContext, typeSystem: TypeSystem, context: CompletionScope): CompletionItem[] | undefined {
  const match = /^(\S+)\s+(?:(\S+)\s+(?:(from)\s+)?)?$/.exec(line.contentBeforeCursor.trimStart());
  if (!match) return undefined;
  const list = currentOperatorList(typeSystem, context, line.indentLevel);
  if (!list) return undefined;
  const operators = typeSystem.operatorConstructorsFrom(list.ownerType, list.expectedType).filter((op) => op.spelling === match[1]);
  const binding = match[2];
  if (operators.some((op) => typeSystem.operatorHasCapability(op, OPERATOR_CAPABILITIES.deploymentShare))) {
    const providers = [...context.visibleIdentifiers.values(), ...context.contextualIdentifiers.filter((item) =>
      item.contextId === context.contextId)].filter((item) => item.deploymentUseNames?.length);
    if (!binding) return uniqueByInsertText(providers.flatMap((item) =>
      item.deploymentUseNames!.map((label) => identifierItem({label}))));
    return match[3] ? uniqueByInsertText(providers.filter((item) => item.deploymentUseNames!.includes(binding)).map(identifierItem))
      : [keyword("from ")];
  }
  if (binding && !match[3] && operators.some((op) =>
    typeSystem.operatorHasCapability(op, OPERATOR_CAPABILITIES.deploymentUse)
    && typeSystem.typeHasCapability(op.targetType, TYPE_CAPABILITIES.infrastructure))) {
    const target = context.visibleIdentifiers.get(binding);
    if (target?.type && typeSystem.typeHasCapability(target.type, TYPE_CAPABILITIES.deploymentProfile)) return undefined;
    return [keyword("as "), keyword("from ")];
  }
  return undefined;
}

function wireRouteQualifierItems(line: LineContext, typeSystem: TypeSystem, context: CompletionScope): CompletionItem[] | undefined {
  const match = /^([^\s]+)\s+\S+\s+(?:(in)\s*)?$/.exec(line.contentBeforeCursor.trimStart());
  if (match === null) return undefined;
  const list = currentOperatorList(typeSystem, context, line.indentLevel);
  if (!list || !typeSystem.operatorConstructorsFrom(list.ownerType, list.expectedType).some((op) =>
    op.spelling === match[1] && typeSystem.operatorHasCapability(op, OPERATOR_CAPABILITIES.deploymentRoute))) return undefined;
  if (!match[2]) return [keyword("in ")];
  const environments = (frame: ElementFrame | undefined) => {
    if (!frame?.identifier) return [];
    const visible = context.visibleIdentifiers.get(frame.identifier);
    if (!frame.referenceContext && visible?.imported) return visible.deploymentEnvironments ?? [];
    return context.contextualIdentifiers.find((item) => item.label === frame.identifier
      && item.contextId === (frame.referenceContext ?? context.contextId))?.deploymentEnvironments ?? [];
  };
  const source = environments(context.frames.find((frame) => frame.indent < line.indentLevel));
  const target = context.operatorFrames.find((frame) => frame.indent < line.indentLevel);
  return (source.length ? source : environments(target)).map((id) => rootReferenceItem(id, context));
}

function architectureItems(
  line: LineContext,
  syntax: SyntaxContext,
  typeSystem: TypeSystem,
  context: CompletionScope,
): CompletionItem[] {
  const operatorList = currentOperatorList(typeSystem, context, line.indentLevel);
  const edgeList = operatorList !== undefined && typeSystem.isAssignable(operatorList.expectedType, EDGE) ? operatorList : undefined;
  const previousOperator = operatorList !== undefined && syntax.previousToken !== undefined
    && line.contentBeforeCursor.trim() === syntax.previousToken.text
    && operatorAllowedInList(typeSystem, operatorList, syntax.previousToken.text)
    ? syntax.previousToken.text
    : undefined;
  if (!line.hasOnlyIndentBeforeCursor
    && operatorList !== undefined
    && (isOperatorTargetPosition(syntax)
      || previousOperator !== undefined)) {
    const operator = previousOperator ?? context.currentOperatorSpelling
      ?? (syntax.previousToken?.type === "OPERATOR_IDENTIFIER" ? syntax.previousToken.text : undefined);
    if (operator === undefined || !operatorAllowedInList(typeSystem, operatorList, operator)) {
      return [];
    }
    return operatorTargetItems(typeSystem, context, operatorList.ownerType, operatorList.expectedType, operator);
  }
  const projectionItems = projectionDefinitionItems(line, syntax, typeSystem, context);
  if (projectionItems !== undefined) return projectionItems;
  const contextualListItems = contextualListReferenceItems(line, typeSystem, context);
  if (contextualListItems !== undefined && (operatorList === undefined || !line.hasOnlyIndentBeforeCursor)) return contextualListItems;
  if (syntax.previousToken?.type === "COLON" && !line.hasOnlyIndentBeforeCursor && rule(syntax, "namedList")) {
    return [newline(line.indentLevel + 1)];
  }
  if (syntax.lineBreakIndentDelta !== undefined) {
    return [newline(line.indentLevel + syntax.lineBreakIndentDelta)];
  }
  if (expectsExtensionConstructor(syntax)) {
    return currentExpectedElementType(typeSystem, context, line.indentLevel)
      .flatMap((expectedType) => typeSystem.constructorsForExpectedType(expectedType))
      .map((constructor) => constructorItem(`${constructor.spelling} `, constructor.ownerType));
  }
  if (expectsExtensionTargetReference(syntax)) {
    const spelling = syntax.activeExtensionConstructor ?? syntax.previousToken?.text;
    const expectedType = spelling === undefined
      ? undefined
      : typeSystem.findConstructor(spelling, parentType(context, line.indentLevel))?.ownerType;
    if (expectedType === undefined) {
      return [];
    }
    return [...context.visibleIdentifiers.values()]
      .filter((identifier) => identifier.type !== undefined && typeSystem.isAssignable(identifier.type, expectedType))
      .map(identifierItem);
  }
  if (expectsContextReference(syntax)) {
    return [...context.visibleContexts].map((label) => rootReferenceItem(label, context));
  }
  const typeSlotTargetItems = currentTypeSlotOperatorTargetItems(typeSystem, context, line, syntax);
  if (typeSlotTargetItems !== undefined) {
    return typeSlotTargetItems;
  }
  if (line.hasOnlyIndentBeforeCursor
    && nearestFrame(context, line.indentLevel) !== undefined
    && operatorList === undefined) {
    return identifierPositionItems(line, typeSystem, context);
  }
  if (expectsIdentifierDeclaration(syntax, typeSystem, context, line)) {
    return [];
  }
  if (rule(syntax, "annotation") || rule(syntax, "annotationName")) {
    return annotationItems();
  }
  if (isAssignmentValuePosition(syntax)) {
    return [];
  }
  if (operatorList !== undefined) {
    const operators = typeSystem.operatorConstructorsFrom(operatorList.ownerType, operatorList.expectedType)
      .map((operator) => operatorItem(`${operator.spelling} `, operator.ownerType));
    return line.hasOnlyIndentBeforeCursor
      ? [...annotationItems(), ...(operatorList.anonymous ? identifierPositionItems(line, typeSystem, context) : currentSlotReferenceItems(typeSystem, context, line.indentLevel)), ...operators, ...(projectionItems ?? []), ...(contextualListItems ?? [])]
      : operators;
  }
  if (expectsIdentifier(syntax) || line.hasOnlyIndentBeforeCursor) {
    return identifierPositionItems(line, typeSystem, context);
  }
  return [];
}

function contextualListReferenceItems(
  line: LineContext,
  typeSystem: TypeSystem,
  context: CompletionScope,
): CompletionItem[] | undefined {
  const list = currentList(context, line.indentLevel);
  const attribute = list === undefined ? undefined : typeSystem.attribute(list.ownerType, list.attribute);
  const expectedType = attribute === undefined ? undefined : referenceAttributeValueType(attribute);
  if (expectedType === undefined) {
    return undefined;
  }
  const candidates = context.contextualIdentifiers
    .filter((identifier) => identifier.type !== undefined && typeSystem.isAssignable(identifier.type, expectedType));
  const supportsContextualReferences = candidates.length > 0
    || attribute?.capabilities?.includes(ATTRIBUTE_CAPABILITIES.referenceOnly) === true;
  if (!supportsContextualReferences) {
    return undefined;
  }
  const words = line.contentBeforeCursor.trim().split(/\s+/).filter((word) => word.length > 0);
  if (words.length === 0) {
    if (candidates.length === 0) {
      return attribute?.capabilities?.includes(ATTRIBUTE_CAPABILITIES.referenceOnly) === true ? [] : undefined;
    }
    const visible = visibleIdentifierItemsForType(typeSystem, context, expectedType);
    const constructors = attribute?.capabilities?.includes(ATTRIBUTE_CAPABILITIES.referenceOnly) === true
      ? []
      : typeSystem.constructorsForExpectedType(expectedType)
        .map((constructor) => constructorItem(`${constructor.spelling} `, constructor.ownerType));
    return uniqueByInsertText([
      ...visible,
      ...candidates.map(identifierItem),
      ...constructors,
    ]);
  }
  if (words.length === 1) {
    return [keyword("from ")];
  }
  if (words.length === 2 && words[1] === "from") {
    return anonymousImportContextItems(line, typeSystem, context) ?? [];
  }
  return undefined;
}

function anonymousImportContextItems(
  line: LineContext,
  typeSystem: TypeSystem,
  context: CompletionScope,
): CompletionItem[] | undefined {
  const words = line.contentBeforeCursor.trim().split(/\s+/).filter((word) => word.length > 0);
  if (words.length !== 2 || words[1] !== "from") {
    return undefined;
  }
  const list = currentList(context, line.indentLevel);
  const attribute = list === undefined ? undefined : typeSystem.attribute(list.ownerType, list.attribute);
  const expectedType = attribute === undefined ? undefined : referenceAttributeValueType(attribute);
  if (expectedType === undefined) {
    return undefined;
  }
  const matchingContexts = unique(context.contextualIdentifiers
    .filter((identifier) => identifier.label === words[0])
    .filter((identifier) => identifier.type !== undefined && typeSystem.isAssignable(identifier.type, expectedType))
    .map((identifier) => identifier.contextId));
  return (matchingContexts.length === 0 ? [...context.visibleContexts] : matchingContexts)
    .map((label) => rootReferenceItem(label, context));
}

function operatorTargetItems(
  typeSystem: TypeSystem,
  context: CompletionScope,
  ownerType: string,
  expectedType: string,
  operatorSpelling: string,
): CompletionItem[] {
  const operators = typeSystem.operatorConstructorsFrom(ownerType, expectedType)
    .filter((operator) => operator.spelling === operatorSpelling);
  const identifiers = operators.flatMap((operator) => typeSystem.isAssignable(operator.ownerType, TYPE_SLOT_REFERENCE)
    ? directReferenceTypeSlotOperator(typeSystem, operator)
      ? visibleIdentifierItemsForType(typeSystem, context, operator.targetType)
      : slotAttributeItemsForType(typeSystem, operator.targetType)
    : valueItemsForExpectedType(typeSystem, context, operator.targetType, {
      includeConstructors: !typeSystem.isAssignable(operator.ownerType, EDGE),
    }));
  const slots = operators
    .filter((operator) => typeSystem.operatorHasCapability(operator, OPERATOR_CAPABILITIES.deploymentUse)
      || typeSystem.operatorHasCapability(operator, OPERATOR_CAPABILITIES.deploymentPlacement))
    .flatMap((operator) => deploymentSlotItems(typeSystem, operator.targetType));
  const unresolved = operators.some((operator) => !typeSystem.isAssignable(operator.ownerType, TYPE_SLOT_REFERENCE))
    ? [...context.visibleIdentifiers.values()].filter((identifier) => identifier.type === undefined).map(identifierItem)
    : [];
  return uniqueByInsertText([...identifiers, ...slots, ...unresolved]);
}

function deploymentSlotItems(
  typeSystem: TypeSystem,
  targetType: string,
): CompletionItem[] {
  if (!typeSystem.typeHasCapability(targetType, TYPE_CAPABILITIES.infrastructure)) {
    return [];
  }
  return uniqueByInsertText(deploymentSlotAttributes(typeSystem)
    .filter((attribute) => attribute.name !== "_")
    .filter((attribute) => {
      const valueType = referenceAttributeValueType(attribute);
      return valueType !== undefined && typeSystem.isAssignable(valueType, targetType);
    })
    .map((attribute) => identifierItem({ label: attribute.name, type: attributeTypeName(attribute) })));
}

function identifierPositionItems(
  line: LineContext,
  typeSystem: TypeSystem,
  context: CompletionScope,
): CompletionItem[] {
  if (currentSingleReferenceSlotIsFilled(typeSystem, context, line.indentLevel)) {
    return [];
  }
  const result: CompletionItem[] = [];
  const implicitObjectType = currentImplicitObjectBodyType(typeSystem, context, line.indentLevel);
  const slotReferenceItems = currentSlotReferenceItems(typeSystem, context, line.indentLevel);
  const implicitObjectTypeSlotOperatorItems = implicitObjectType === undefined
    ? []
    : typeSlotOperatorItems(typeSystem, implicitObjectType);
  if (slotReferenceItems.length > 0 && implicitObjectType === undefined) {
    return slotReferenceItems;
  }
  result.push(...slotReferenceItems);
  const currentOwnerTypes = implicitObjectType === undefined
    ? ownerTypes(context, line.indentLevel)
    : [implicitObjectType];
  const currentOwnerType = currentOwnerTypes[0] ?? CONTEXT;
  if (line.indentLevel > 0) {
    const assigned = implicitObjectType === undefined
      ? assignedAttributes(context, line.indentLevel)
      : new Set<string>();
    const attributes = new Map(currentOwnerTypes
      .flatMap((type) => [...typeSystem.attributes(type).entries()]));
    for (const attribute of attributes.values()) {
      if (attribute.name !== "_" && !assigned.has(attribute.name)) {
        result.push(attributeItem(
          typeSystem.isNestedAttribute(attribute)
            ? `${attribute.name}:${newline(line.indentLevel + 1).insertText}`
            : `${attribute.name} = `,
          attributeTypeName(attribute),
        ));
      }
    }
    result.push(...(implicitObjectType === currentOwnerType
      ? implicitObjectTypeSlotOperatorItems
      : typeSlotOperatorItems(typeSystem, currentOwnerType)));
  }
  const expectedElementTypes = currentExpectedElementType(typeSystem, context, line.indentLevel);
  const prefixOperators = prefixOperatorItems(typeSystem, currentOwnerType, expectedElementTypes);
  const extensionConstructors = expectedElementTypes.flatMap((expectedType) => typeSystem.constructorsForExpectedType(expectedType));
  if (line.hasOnlyIndentBeforeCursor && (prefixOperators.length > 0 || extensionConstructors.length > 0)) {
    result.push(...annotationItems());
  }
  result.push(...prefixOperators);
  if (extensionConstructors.length > 0) {
    result.push(keyword("extend "));
  }
  for (const constructor of extensionConstructors) {
    result.push(constructorItem(`${constructor.spelling} `, constructor.ownerType));
  }
  if (line.indentLevel === 0 && context.contextId !== undefined) {
    result.push(keyword("import "));
  }
  if (line.indentLevel === 0 && context.contextId === undefined) {
    result.push(keyword("context "));
    result.push(keyword("environment "));
    result.push(keyword("flow "));
  }
  return result;
}

function currentTypeSlotOperatorTargetItems(
  typeSystem: TypeSystem,
  context: CompletionScope,
  line: LineContext,
  syntax: SyntaxContext,
): CompletionItem[] | undefined {
  if (!(rule(syntax, "identifierDeclaration") || rule(syntax, "listValue")) || syntax.previousToken?.text === undefined) {
    return undefined;
  }
  const owner = currentCompletionOwnerType(typeSystem, context, line.indentLevel);
  const operators = typeSlotOperatorsForOwner(typeSystem, owner)
    .filter((operator) => operator.spelling === syntax.previousToken?.text);
  if (operators.length === 0) {
    return undefined;
  }
  return operators.flatMap((operator) => directReferenceTypeSlotOperator(typeSystem, operator)
    ? visibleIdentifierItemsForType(typeSystem, context, operator.targetType)
    : slotAttributeItemsForType(typeSystem, operator.targetType));
}

function rootReferenceItem(label: string, context: CompletionScope): CompletionItem {
  const type = context.rootTypes?.get(label);
  return identifierItem({ label, ...(type === undefined ? {} : { type }) });
}

function contextReferenceItems(context: CompletionScope): CompletionItem[] {
  return [...context.visibleContexts].map((label) => rootReferenceItem(label, context));
}

function expectsTypeReference(syntax: SyntaxContext): boolean {
  return rule(syntax, "typeReference")
    || rule(syntax, "typeUnion")
    || rule(syntax, "typeIdentifier")
    || ["OF", "ON", "OR", "REQUIRED"].includes(syntax.previousToken?.type ?? "");
}

function isAssignmentValuePosition(syntax: SyntaxContext): boolean {
  return rule(syntax, "textValue")
    || rule(syntax, "assignment")
    || (syntax.activeAssignmentName !== undefined && syntax.previousToken?.type === "EQ");
}

function expectsBodyItem(syntax: SyntaxContext): boolean {
  return rule(syntax, "typeBodyItem")
    || rule(syntax, "operatorBodyItem")
    || rule(syntax, "defineTypeDeclaration")
    || rule(syntax, "defineOperatorDeclaration")
    || rule(syntax, "extendTypeDeclaration")
    || token(syntax, "CONSTRUCTOR")
    || token(syntax, "REQUIRED")
    || token(syntax, "TYPE_IDENTIFIER")
    || token(syntax, "LIST_TYPE");
}

function expectsIdentifier(syntax: SyntaxContext): boolean {
  return token(syntax, "IDENTIFIER")
    || rule(syntax, "architectureFile")
    || rule(syntax, "architectureBodyItem")
    || rule(syntax, "objectBody")
    || rule(syntax, "namedList")
    || rule(syntax, "objectDeclaration")
    || rule(syntax, "insight");
}

function expectsContextReference(syntax: SyntaxContext): boolean {
  return rule(syntax, "contextReference")
    || rule(syntax, "environmentReference")
    || (rule(syntax, "namedImportDeclaration") && syntax.previousToken?.type === "CONTEXT")
    || (rule(syntax, "namedImportDeclaration") && syntax.previousToken?.type === "ENVIRONMENT")
    || (rule(syntax, "anonymousImportDeclaration") && syntax.previousToken?.type === "CONTEXT")
    || (syntax.previousToken?.type === "CONTEXT" && syntax.previousPreviousToken?.type === "FROM");
}

function expectsExtensionConstructor(syntax: SyntaxContext): boolean {
  return rule(syntax, "extensionConstructor")
    || (rule(syntax, "objectExtension") && token(syntax, "CONTEXT"));
}

function expectsExtensionTargetReference(syntax: SyntaxContext): boolean {
  return rule(syntax, "extensionTargetReference")
    || (rule(syntax, "objectExtension") && token(syntax, "IDENTIFIER"));
}

function expectsIdentifierDeclaration(
  syntax: SyntaxContext,
  typeSystem: TypeSystem,
  context: CompletionScope,
  line: LineContext,
): boolean {
  if (rule(syntax, "identifierReference")
    || rule(syntax, "contextReference")
    || rule(syntax, "importAlias")
    || rule(syntax, "extensionTargetReference")
    || expectsContextReference(syntax)) {
    return false;
  }
  return rule(syntax, "contextDeclarationName")
    || rule(syntax, "environmentDeclarationName")
    || rule(syntax, "flowDeclarationName")
    || rule(syntax, "identifierDeclaration")
    || syntax.previousToken?.type === "CONTEXT"
    || syntax.previousToken?.type === "ENVIRONMENT"
    || syntax.previousToken?.type === "FLOW"
    || (syntax.previousToken !== undefined
      && previousTypeConstructor(syntax, typeSystem, parentType(context, line.indentLevel)) !== undefined);
}

function previousTypeConstructor(
  syntax: SyntaxContext,
  typeSystem: TypeSystem,
  parent: string,
) {
  const spelling = syntax.previousToken?.text;
  return spelling === undefined
    ? undefined
    : typeSystem.findConstructor(spelling, parent) ?? typeSystem.findConstructor(spelling, NOTHING);
}

function isOperatorTargetPosition(syntax: SyntaxContext): boolean {
  return rule(syntax, "identifierReference")
    || rule(syntax, "operatorInvocation")
    || (syntax.previousToken?.type === "OPERATOR_IDENTIFIER" && syntax.expectedTokenNames.has("IDENTIFIER"));
}

function currentExpectedElementType(
  typeSystem: TypeSystem,
  context: CompletionScope,
  indent: number,
): readonly string[] {
  const list = currentList(context, indent);
  if (list !== undefined) {
    const attribute = typeSystem.attribute(list.ownerType, list.attribute);
    const nestedElementType = attribute === undefined ? undefined : typeSystem.nestedElementType(attribute);
    if (nestedElementType !== undefined) {
      return [nestedElementType];
    }
  }
  const anonymous = typeSystem.anonymousListAttribute(parentType(context, indent));
  return anonymous?.listElementType === undefined ? [] : [anonymous.listElementType];
}

function currentNamedSlotExpectedType(
  typeSystem: TypeSystem,
  context: CompletionScope,
  indent: number,
): string | undefined {
  const list = currentList(context, indent);
  if (list === undefined) {
    return undefined;
  }
  const attribute = typeSystem.attribute(list.ownerType, list.attribute);
  return attribute === undefined ? undefined : typeSystem.nestedElementType(attribute);
}

function currentImplicitObjectBodyType(
  typeSystem: TypeSystem,
  context: CompletionScope,
  indent: number,
): string | undefined {
  const list = currentList(context, indent);
  if (list === undefined) {
    return undefined;
  }
  const attribute = typeSystem.attribute(list.ownerType, list.attribute);
  return attribute !== undefined
    && typeSystem.isObjectAttribute(attribute)
    && !isInfrastructureReferenceAttribute(attribute)
    ? attribute.type
    : undefined;
}

function currentSingleReferenceSlotIsFilled(
  typeSystem: TypeSystem,
  context: CompletionScope,
  indent: number,
): boolean {
  const frameIndent = nearestFrame(context, indent)?.frame.indent ?? -1;
  return context.lists
    .filter((list) => list.indent > frameIndent && list.indent < indent && list.hasDirectValue)
    .some((list) => {
      const attribute = typeSystem.attribute(list.ownerType, list.attribute);
      return attribute !== undefined && attribute.list !== true && typeSystem.isObjectAttribute(attribute);
    });
}

function currentCompletionOwnerType(
  typeSystem: TypeSystem,
  context: CompletionScope,
  indent: number,
): string {
  return currentImplicitObjectBodyType(typeSystem, context, indent) ?? ownerType(context, indent);
}

function typeSlotOperatorItems(typeSystem: TypeSystem, owner: string): CompletionItem[] {
  return typeSlotOperatorsForOwner(typeSystem, owner)
    .map((operator) => operatorItem(`${operator.spelling} `, operator.ownerType));
}

function prefixOperatorItems(
  typeSystem: TypeSystem,
  owner: string,
  expectedElementTypes: readonly string[],
): CompletionItem[] {
  if (expectedElementTypes.length === 0) {
    return [];
  }
  return typeSystem.operatorConstructorsFrom(owner)
    .filter((operator) => !typeSystem.isAssignable(operator.ownerType, TYPE_SLOT_REFERENCE))
    .filter((operator) => expectedElementTypes.some((expectedType) => typeSystem.isAssignable(operator.ownerType, expectedType)))
    .filter((operator) => expectedElementTypes.some((expectedType) => typeSystem.isAssignable(operator.targetType, expectedType)))
    .map((operator) => operatorItem(`${operator.spelling} `, operator.ownerType));
}

function typeSlotOperatorsForOwner(typeSystem: TypeSystem, owner: string) {
  return typeSystem.operatorConstructorsFrom(owner, typeSystem.anonymousListAttribute(owner)?.listElementType)
    .filter((operator) => typeSystem.isAssignable(operator.ownerType, TYPE_SLOT_REFERENCE));
}

function directReferenceTypeSlotOperator(
  typeSystem: TypeSystem,
  operator: { readonly ownerType: string; readonly targetType: string },
): boolean {
  const referenceAttributes = [...typeSystem.attributes(operator.ownerType).values()]
    .filter((attribute) => attribute.list !== true)
    .filter((attribute) => {
      const valueType = referenceAttributeValueType(attribute);
      return valueType !== undefined
        && (typeSystem.isAssignable(valueType, operator.targetType) || typeSystem.isAssignable(operator.targetType, valueType));
    });
  return referenceAttributes.length === 1;
}

function visibleIdentifierItemsForType(
  typeSystem: TypeSystem,
  context: CompletionScope,
  targetType: string,
): CompletionItem[] {
  return [...context.visibleIdentifiers.values()]
    .filter((identifier) => identifier.type !== undefined && typeSystem.isAssignable(identifier.type ?? NOTHING, targetType))
    .map(identifierItem);
}

function slotAttributeItemsForType(
  typeSystem: TypeSystem,
  targetType: string,
): CompletionItem[] {
  const attributes = new Map([
    ...[targetType, ...typeSystem.descendantTypes(targetType)]
      .flatMap((type) => [...typeSystem.attributes(type).entries()]),
  ]);
  return [...attributes.values()]
    .filter((attribute) => attribute.name !== "_")
    .filter((attribute) => {
      const valueType = referenceAttributeValueType(attribute);
      return valueType !== undefined
        && valueType !== "Text"
        && typeSystem.enumValues(valueType).length === 0;
    })
    .map((attribute) => attributeItem(attribute.name, attributeTypeName(attribute)));
}

function referenceAttributeValueType(attribute: { readonly type: string; readonly list?: boolean; readonly listElementType?: string }): string | undefined {
  return attribute.list === true ? attribute.listElementType ?? attribute.type : attribute.type;
}

function currentSlotReferenceItems(
  typeSystem: TypeSystem,
  context: CompletionScope,
  indent: number,
): CompletionItem[] {
  const expectedType = currentNamedSlotExpectedType(typeSystem, context, indent);
  if (expectedType === undefined) {
    return [];
  }
  const list = currentList(context, indent);
  const attribute = list === undefined ? undefined : typeSystem.attribute(list.ownerType, list.attribute);
  return [
    ...typeSystem.enumValues(expectedType).map((value) => enumValue(value, expectedType)),
    ...[...context.visibleIdentifiers.values()]
      .filter((identifier) => identifier.type !== undefined && typeSystem.isAssignable(identifier.type, expectedType))
      .map(identifierItem),
    ...(attribute !== undefined && isInfrastructureReferenceAttribute(attribute)
      ? []
      : typeSystem.constructorsForExpectedType(expectedType)
        .map((constructor) => constructorItem(`${constructor.spelling} `, constructor.ownerType))),
  ];
}

function isInfrastructureReferenceAttribute(
  attribute: { readonly capabilities?: readonly string[] },
): boolean {
  return attribute.capabilities?.some((capability) =>
    capability === ATTRIBUTE_CAPABILITIES.placementOwner
      || capability === ATTRIBUTE_CAPABILITIES.infrastructureUses
  ) === true;
}

function currentOperatorList(
  typeSystem: TypeSystem,
  context: CompletionScope,
  indent: number,
): { readonly ownerType: string; readonly expectedType: string; readonly anonymous: boolean } | undefined {
  const list = currentList(context, indent);
  const listOwnerType = list?.ownerType ?? currentCompletionOwnerType(typeSystem, context, indent);
  const expectedType = typeSystem.attribute(listOwnerType, list?.attribute ?? "_")?.listElementType;
  return expectedType !== undefined && typeSystem.operatorConstructorsForExpectedType(expectedType).length > 0
    ? { ownerType: listOwnerType, expectedType, anonymous: list === undefined }
    : undefined;
}

function operatorAllowedInList(
  typeSystem: TypeSystem,
  edgeList: { readonly ownerType: string; readonly expectedType: string },
  operator: string,
): boolean {
  return typeSystem.operatorConstructorsFrom(edgeList.ownerType, edgeList.expectedType)
    .some((constructor) => constructor.spelling === operator);
}

function ownerType(context: CompletionScope, indent: number): string {
  return ownerTypes(context, indent)[0] ?? CONTEXT;
}

function ownerTypes(context: CompletionScope, indent: number): readonly string[] {
  const frame = nearestFrame(context, indent)?.frame;
  if (frame === undefined) {
    return [CONTEXT];
  }
  return frame.completionTypes ?? [frame.type];
}

function parentType(context: CompletionScope, indent: number): string {
  return ownerType(context, indent);
}

function currentList(context: CompletionScope, indent: number) {
  const nearestFrameIndent = Math.max(
    -1,
    ...context.frames.filter((frame) => frame.indent < indent).map((frame) => frame.indent),
    ...context.operatorFrames.filter((frame) => frame.indent < indent).map((frame) => frame.indent),
  );
  return context.lists.find((list) => list.indent < indent && list.indent > nearestFrameIndent);
}

function currentOperator(context: CompletionScope, indent: number): string | undefined {
  const frame = nearestFrame(context, indent);
  return frame?.kind === "operator" ? frame.frame.type : undefined;
}

function assignedAttributes(context: CompletionScope, indent: number): ReadonlySet<string> {
  return nearestFrame(context, indent)?.frame.assignedAttributes ?? new Set<string>();
}

function nearestFrame(
  context: CompletionScope,
  indent: number,
): { readonly kind: "element" | "operator"; readonly frame: { readonly indent: number; readonly type: string; readonly completionTypes?: readonly string[]; readonly assignedAttributes: ReadonlySet<string> } } | undefined {
  return [
    ...context.frames.map((frame) => ({ kind: "element" as const, frame })),
    ...context.operatorFrames.map((frame) => ({ kind: "operator" as const, frame })),
  ]
    .filter((candidate) => candidate.frame.indent < indent)
    .sort((left, right) => right.frame.indent - left.frame.indent || frameKindRank(right.kind) - frameKindRank(left.kind))[0];
}

function frameKindRank(kind: "element" | "operator"): number {
  return kind === "operator" ? 1 : 0;
}

function sortAndFilter(items: readonly CompletionItem[], replacementPrefix: string): CompletionItem[] {
  return uniqueByInsertText(items)
    .filter((item) => {
      if (!(replacementPrefix.length === 0
        || item.insertText.startsWith(replacementPrefix)
        || item.label.startsWith(replacementPrefix))) {
        return false;
      }
      return true;
    })
    .sort((left, right) => left.kind.localeCompare(right.kind) || left.label.localeCompare(right.label));
}

function uniqueByInsertText(items: readonly CompletionItem[]): CompletionItem[] {
  const seen = new Set<string>();
  return [...items]
    .filter((item) => {
      if (seen.has(item.insertText)) {
        return false;
      }
      seen.add(item.insertText);
      return true;
    });
}

function rule(syntax: SyntaxContext, name: string): boolean {
  return syntax.ruleStack.includes(name);
}

function token(syntax: SyntaxContext, name: string): boolean {
  return syntax.expectedTokenNames.has(name);
}

function emptySyntax(): SyntaxContext {
  return { expectedTokenNames: new Set(), ruleStack: [] };
}

function keyword(text: string): CompletionItem {
  return { label: text.trimEnd(), insertText: text, kind: "KEYWORD" };
}

function type(text: string, typeSystem: TypeSystem): CompletionItem {
  const label = text.trimEnd();
  const definition = typeSystem.definition(label);
  if (definition === undefined) {
    return { label, insertText: text, kind: "TYPE", typeName: label };
  }
  const constructors = [...new Map([
    ...typeSystem.constructorsForExpectedType(label),
    ...typeSystem.operatorConstructorsForExpectedType(label),
  ]
    .map((constructor) => [
      `${constructor.spelling}\u0000${constructor.ownerType}`,
      { spelling: constructor.spelling, ownerType: constructor.ownerType },
    ] as const)).values()]
    .sort((left, right) => left.spelling.localeCompare(right.spelling) || left.ownerType.localeCompare(right.ownerType));
  return {
    label,
    insertText: text,
    kind: "TYPE",
    typeName: label,
    documentation: {
      header: label,
      type: {
        abstract: typeSystem.isAbstract(label),
        ...(definition.baseType === undefined ? {} : { baseType: definition.baseType }),
        constructors,
      },
    },
  };
}

function constructorItem(text: string, typeName: string): CompletionItem {
  return { label: text.trimEnd(), insertText: text, kind: "CONSTRUCTOR", typeName };
}

function operatorItem(text: string, typeName: string): CompletionItem {
  return { label: text.trimEnd(), insertText: text, kind: "OPERATOR", typeName };
}

function variableItem(text: string): CompletionItem {
  return { label: text.trimEnd(), insertText: text, kind: "KEYWORD" };
}

function attributeTypeName(attribute: AttributeDefinition): string {
  return attribute.list === true ? `List of ${attribute.listElementType ?? attribute.type}` : attribute.type;
}

function attributeItem(text: string, typeName?: string): CompletionItem {
  const separator = text.indexOf(":") >= 0 ? text.indexOf(":") : text.indexOf("=");
  const label = separator < 0 ? text.trimEnd() : text.slice(0, separator).trimEnd();
  return { label, insertText: text, kind: "ATTRIBUTE", ...(typeName === undefined ? {} : { typeName }) };
}

function identifierItem(identifier: string | VisibleIdentifier): CompletionItem {
  const label = typeof identifier === "string" ? identifier : identifier.label;
  return {
    label,
    insertText: label,
    kind: "IDENTIFIER",
    ...(typeof identifier !== "string" && identifier.type !== undefined ? { typeName: identifier.type } : {}),
    ...(typeof identifier !== "string" && identifier.imported === true ? { imported: true } : {}),
    ...(typeof identifier !== "string" && identifier.documentation !== undefined
      ? { documentation: identifier.documentation }
      : {}),
  };
}

function enumValue(text: string, typeName: string): CompletionItem {
  return { label: text, insertText: text, kind: "ENUM_VALUE", typeName };
}

function annotation(insertText: string, label = insertText): CompletionItem {
  return { label, insertText, kind: "ANNOTATION" };
}

function annotationItems(): CompletionItem[] {
  return [annotation("@planned"), annotation("@deprecated"), annotation("@icon(", "@icon")];
}

function iconValueCompletion(
  source: string,
  cursorOffset: number,
): { readonly query: string; readonly start: number; readonly end: number } | undefined {
  const lineStart = source.lastIndexOf("\n", Math.max(0, cursorOffset - 1)) + 1;
  const before = source.slice(lineStart, cursorOffset);
  const match = /@icon\(\s*([a-zA-Z0-9_.+#-]*)$/.exec(before);
  if (match === null) return undefined;
  const query = match[1] ?? "";
  const start = cursorOffset - query.length;
  let end = cursorOffset;
  while (end < source.length && /[a-zA-Z0-9_.+#-]/.test(source[end] ?? "")) end++;
  return { query, start, end };
}

function unique<T>(items: readonly T[]): T[] {
  return [...new Set(items)];
}

function newline(indentLevel: number): CompletionItem {
  return { label: "\\n", insertText: `\n${" ".repeat(indentLevel * 4)}`, kind: "NEWLINE" };
}

function currentTokenType(
  source: string,
  cursorOffset: number,
  replacementStartOffset: number,
  replacementEndOffset: number,
): string | undefined {
  const tokenization = tokenizeInsightSource(source);
  for (const token of tokenization.tokens) {
    const type = tokenType(token);
    const start = tokenStart(token);
    const stop = tokenStop(token);
    const name = tokenName(tokenization.tokenName, type);
    if (type === -1) {
      return undefined;
    }
    if (start < 0 || stop < 0 || isTechnicalTokenType(name)) {
      continue;
    }
    const end = stop + 1;
    if (start < replacementEndOffset
      && replacementStartOffset < end
      && start <= cursorOffset
      && cursorOffset < end) {
      return name;
    }
  }
  return undefined;
}

function isTechnicalTokenType(name: string): boolean {
  return name === "EOL"
    || name === "INDENT"
    || name === "DEDENT"
    || name === "WRAP"
    || name === "UNWRAP"
    || name === "WHITESPACE"
    || name === "VALUE_EOL";
}
