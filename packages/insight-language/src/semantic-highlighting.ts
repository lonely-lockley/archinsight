import {
  childrenOf,
  firstChildByRule,
  firstDescendantByRule,
  firstTokenByName,
  parseInsightSource,
  ruleName,
  terminalSymbol,
  textOf,
  tokenColumn,
  tokenLine,
  tokenName,
  tokenStart,
  tokenStop,
  tokenType,
  type AntlrParseTreeLike,
  type AntlrTokenLike,
  type TokenNameResolver,
} from "./parser-facade.js";
import type { LanguageSnapshot } from "./contracts.js";
import { CONTEXT, TypeSystem } from "./type-system.js";
import { isOperatorInvocation, readOperatorInvocation } from "./operator-invocation.js";

export const insightSemanticTokenTypes = [
  "keyword",
  "type",
  "operator",
  "string",
  "comment",
  "property",
  "function",
  "variable",
  "annotation",
] as const;

export type InsightSemanticTokenType = typeof insightSemanticTokenTypes[number];

export const insightSemanticTokenModifiers = ["declaration"] as const;

export type InsightSemanticTokenModifier = typeof insightSemanticTokenModifiers[number];

export interface InsightSemanticToken {
  readonly line: number;
  readonly column: number;
  readonly length: number;
  readonly type: InsightSemanticTokenType;
  readonly modifiers?: readonly InsightSemanticTokenModifier[];
}

interface TokenClassification {
  readonly type: InsightSemanticTokenType;
  readonly modifiers?: readonly InsightSemanticTokenModifier[];
}

const emptySnapshot: LanguageSnapshot = {
  schemaVersion: "semantic-highlighting",
  types: [],
  constructors: [],
  operators: [],
  enums: [],
  presentations: [],
};

const keywordTokens = new Set([
  "DEFINE",
  "ABSTRACT",
  "EXTEND",
  "PRESENTATION",
  "TYPE",
  "OPERATOR",
  "ENUM",
  "OF",
  "OR",
  "ON",
  "CONSTRUCTOR",
  "REQUIRED",
  "IMPORT",
  "BIND",
  "FROM",
  "IN",
  "AS",
  "CONTEXT",
  "ENVIRONMENT",
  "FLOW",
  "GROUP_VALUE_START",
  "LOOP_VALUE_START",
  "IF_VALUE_START",
  "ELSEIF_VALUE_START",
  "GROUP",
  "LOOP",
  "CONDITION",
  "IF",
  "ELSE",
  "REF",
  "PROJECT",
  "IMPLEMENTATION",
]);

const declarationKeywordTokens = new Set(["CONSTRUCTOR", "REQUIRED"]);
const typeTokens = new Set(["LIST_TYPE", "TYPE_IDENTIFIER"]);
const annotationTokens = new Set([
  "ATTRIBUTE_ANNOTATION",
  "PLANNED_ANNOTATION",
  "DEPRECATED_ANNOTATION",
  "ICON_ANNOTATION",
]);
const projectionEndpointTokens = new Set(["PROJECTION_FROM", "PROJECTION_TO", "PROJECTION_THIS"]);
const projectionDereferenceTokens = new Set(["PROJECTION_SLOT", "PROJECTION_OWNER"]);
const neutralSymbolTokens = new Set(["ANONYMOUS_ATTRIBUTE", "COLON", "EQ", "LPAREN", "RPAREN"]);

export function semanticHighlightInsight(
  source: string,
  snapshot: LanguageSnapshot = emptySnapshot,
): readonly InsightSemanticToken[] {
  const input = parseInsightSource({
    sourceName: "semantic.ai",
    source,
  });
  const typeSystem = new TypeSystem(snapshot);
  const classifications = new Map<number, TokenClassification>();
  if (input.syntax.root !== undefined) {
    classifyTree(input.syntax.root, input.syntax.ruleNames, input.syntax.tokenName, typeSystem, classifications);
  }
  const result: InsightSemanticToken[] = [];
  for (let index = 0; index < input.tokens.length; index++) {
    const token = input.tokens[index]!;
    const start = tokenStart(token);
    const stop = tokenStop(token);
    if (start < 0 || stop < start || tokenType(token) === -1) {
      continue;
    }
    const name = tokenName(input.tokenName, tokenType(token));
    if (isTechnicalTokenName(name)) {
      continue;
    }
    const classification = classifications.get(start) ?? fallbackClassification(name, token, nextVisibleToken(input.tokens, index, input.tokenName), input.tokenName);
    if (classification === undefined) {
      continue;
    }
    result.push({
      line: Math.max(0, tokenLine(token) - 1),
      column: Math.max(0, tokenColumn(token)),
      length: stop - start + 1,
      type: classification.type,
      ...(classification.modifiers === undefined ? {} : { modifiers: classification.modifiers }),
    });
  }
  result.sort((left, right) => left.line - right.line || left.column - right.column || left.length - right.length);
  return result;
}

function classifyTree(
  tree: AntlrParseTreeLike,
  ruleNames: readonly string[],
  tokenNameResolver: TokenNameResolver,
  typeSystem: TypeSystem,
  classifications: Map<number, TokenClassification>,
  ownerType = CONTEXT,
  expectedType?: string,
): void {
  switch (ruleName(tree, ruleNames)) {
    case "defineTypeDeclaration":
      markFirstChildRule(tree, "typeIdentifier", ruleNames, classifications, "type", ["declaration"]);
      break;
    case "contextDeclaration":
      markFirstChildRule(tree, "contextDeclarationName", ruleNames, classifications, "variable", ["declaration"]);
      break;
    case "environmentDeclaration":
      markFirstChildRule(tree, "environmentDeclarationName", ruleNames, classifications, "variable", ["declaration"]);
      break;
    case "flowDeclaration":
      markFirstChildRule(tree, "flowDeclarationName", ruleNames, classifications, "variable", ["declaration"]);
      break;
    case "namedImportDeclaration":
      markFirstChildRule(tree, "identifierReference", ruleNames, classifications, "variable");
      markFirstChildRule(tree, "contextReference", ruleNames, classifications, "variable");
      markFirstChildRule(tree, "environmentReference", ruleNames, classifications, "variable");
      markFirstChildRule(tree, "importAlias", ruleNames, classifications, "variable", ["declaration"]);
      break;
    case "flowBindingDeclaration":
      markFirstChildRule(tree, "flowBindingSelector", ruleNames, classifications, "variable");
      markFirstChildRule(tree, "flowBindingOwner", ruleNames, classifications, "variable");
      markFirstChildRule(tree, "flowBindingAlias", ruleNames, classifications, "variable", ["declaration"]);
      break;
    case "objectDeclaration":
      classifyObjectDeclaration(tree, ruleNames, typeSystem, classifications);
      break;
    case "objectExtension":
      markFirstChildRule(tree, "extensionConstructor", ruleNames, classifications, "function");
      markFirstChildRule(tree, "extensionTargetReference", ruleNames, classifications, "variable");
      break;
    case "operatorInvocation":
      classifyInvocation(tree, ruleNames, classifications);
      break;
    case "namedList":
      markFirstChildRule(tree, "listName", ruleNames, classifications, "property", ["declaration"]);
      break;
    case "listValue":
      if (isOperatorInvocation(tree, ruleNames, typeSystem, expectedType)) {
        classifyInvocation(tree, ruleNames, classifications);
      } else {
        markFirstChildRule(tree, "identifierReference", ruleNames, classifications, "variable");
      }
      break;
    case "typeConstructorDeclaration":
      markFirstChildRule(tree, "constructorName", ruleNames, classifications, "function", ["declaration"]);
      break;
    case "operatorConstructorDeclaration":
      markFirstChildRule(tree, "constructorIdentifier", ruleNames, classifications, "function", ["declaration"]);
      break;
    case "attributeDeclaration":
      markFirstChildRule(tree, "identifier", ruleNames, classifications, "property", ["declaration"]);
      break;
    case "anonymousListAttributeDeclaration":
      markFirstChildToken(tree, "ANONYMOUS_ATTRIBUTE", tokenNameResolver, classifications, "property", ["declaration"]);
      break;
    case "assignment":
      markFirstChildRule(tree, "attributeName", ruleNames, classifications, "property");
      break;
    case "presentationAssignment":
      markFirstChildRule(tree, "presentationPropertyIdentifier", ruleNames, classifications, "property");
      break;
    case "presentationSection":
      markFirstChildRule(tree, "identifier", ruleNames, classifications, "property", ["declaration"]);
      break;
    case "enumValueDeclaration":
      markFirstChildRule(tree, "identifier", ruleNames, classifications, "variable", ["declaration"]);
      break;
    case "relationInvocation":
      markFirstChildRule(tree, "operatorIdentifier", ruleNames, classifications, "operator");
      break;
    case "relationReference":
      if (firstChildByRule(tree, "identifier", ruleNames) !== undefined) {
        markFirstChildRule(tree, "identifier", ruleNames, classifications, "property");
      }
      break;
    case "relationSlotDereference":
      markFirstChildRule(tree, "identifier", ruleNames, classifications, "property");
      break;
  }

  const kind = ruleName(tree, ruleNames);
  if (kind === "namedList") {
    const name = firstChildByRule(tree, "listName", ruleNames);
    const attribute = name === undefined ? undefined : typeSystem.attribute(ownerType, textOf(name));
    expectedType = attribute === undefined ? undefined : typeSystem.nestedElementType(attribute);
  } else if (kind === "objectDeclaration" || kind === "operatorInvocation") {
    const invocation = readOperatorInvocation(tree, ruleNames);
    const constructor = firstChildByRule(tree, "elementConstructor", ruleNames);
    const constructedType = constructor === undefined ? undefined : typeSystem.findConstructor(textOf(constructor), expectedType)?.ownerType;
    const operatorTypes = invocation === undefined ? [] : [...new Set(typeSystem.operatorConstructorsFrom(ownerType, expectedType)
      .filter((operator) => operator.spelling === textOf(invocation.operator)).map((operator) => operator.ownerType))];
    ownerType = operatorTypes.length === 1 ? operatorTypes[0]! : constructedType ?? ownerType;
    expectedType = typeSystem.anonymousListAttribute(ownerType)?.listElementType;
  }
  for (const child of childrenOf(tree)) {
    classifyTree(child, ruleNames, tokenNameResolver, typeSystem, classifications, ownerType, expectedType);
  }
}

function classifyInvocation(
  tree: AntlrParseTreeLike,
  ruleNames: readonly string[],
  classifications: Map<number, TokenClassification>,
): void {
  const invocation = readOperatorInvocation(tree, ruleNames);
  if (invocation === undefined) return;
  markFirstTerminal(invocation.operator, classifications, "operator");
  if (invocation.anonymousImport) markFirstChildRule(invocation.anonymousImport, "contextReference", ruleNames, classifications, "variable");
  if (invocation.alias) markFirstTerminal(invocation.alias, classifications, "variable", ["declaration"]);
  if (invocation.target !== undefined) markFirstTerminal(invocation.target, classifications, "variable");
}

function classifyObjectDeclaration(
  tree: AntlrParseTreeLike,
  ruleNames: readonly string[],
  typeSystem: TypeSystem,
  classifications: Map<number, TokenClassification>,
): void {
  const prefix = firstChildByRule(tree, "namedPrefixOperatorInvocation", ruleNames);
  if (prefix !== undefined) {
    markFirstDescendantRule(prefix, "operatorIdentifier", ruleNames, classifications, "operator");
    markFirstChildRule(tree, "elementConstructor", ruleNames, classifications, "function");
    markFirstChildRule(tree, "identifierDeclaration", ruleNames, classifications, "variable", ["declaration"]);
    return;
  }

  const constructor = firstChildByRule(tree, "elementConstructor", ruleNames);
  if (constructor !== undefined && typeSystem.hasOperatorConstructor(textOf(constructor))) {
    classifyInvocation(tree, ruleNames, classifications);
    return;
  }

  markFirstChildRule(tree, "elementConstructor", ruleNames, classifications, "function");
  markFirstChildRule(tree, "identifierDeclaration", ruleNames, classifications, "variable", ["declaration"]);
}

function markFirstChildRule(
  tree: AntlrParseTreeLike,
  targetRule: string,
  ruleNames: readonly string[],
  classifications: Map<number, TokenClassification>,
  type: InsightSemanticTokenType,
  modifiers?: readonly InsightSemanticTokenModifier[],
): void {
  const child = firstChildByRule(tree, targetRule, ruleNames);
  if (child !== undefined) {
    markFirstTerminal(child, classifications, type, modifiers);
  }
}

function markFirstDescendantRule(
  tree: AntlrParseTreeLike,
  targetRule: string,
  ruleNames: readonly string[],
  classifications: Map<number, TokenClassification>,
  type: InsightSemanticTokenType,
  modifiers?: readonly InsightSemanticTokenModifier[],
): void {
  const child = firstDescendantByRule(tree, targetRule, ruleNames);
  if (child !== undefined) {
    markFirstTerminal(child, classifications, type, modifiers);
  }
}

function markFirstChildToken(
  tree: AntlrParseTreeLike,
  targetToken: string,
  tokenNameResolver: TokenNameResolver,
  classifications: Map<number, TokenClassification>,
  type: InsightSemanticTokenType,
  modifiers?: readonly InsightSemanticTokenModifier[],
): void {
  const token = firstTokenByName(tree, targetToken, tokenNameResolver);
  if (token !== undefined) {
    markToken(token, classifications, type, modifiers);
  }
}

function markFirstTerminal(
  tree: AntlrParseTreeLike,
  classifications: Map<number, TokenClassification>,
  type: InsightSemanticTokenType,
  modifiers?: readonly InsightSemanticTokenModifier[],
): void {
  const symbol = terminalSymbol(tree);
  if (symbol !== undefined) {
    markToken(symbol, classifications, type, modifiers);
    return;
  }
  for (const child of childrenOf(tree)) {
    const previousSize = classifications.size;
    markFirstTerminal(child, classifications, type, modifiers);
    if (classifications.size > previousSize) {
      return;
    }
  }
}

function markToken(
  token: AntlrTokenLike,
  classifications: Map<number, TokenClassification>,
  type: InsightSemanticTokenType,
  modifiers?: readonly InsightSemanticTokenModifier[],
): void {
  const start = tokenStart(token);
  if (start >= 0) {
    classifications.set(start, { type, ...(modifiers === undefined ? {} : { modifiers }) });
  }
}

function fallbackClassification(
  token: string,
  current: AntlrTokenLike,
  next: AntlrTokenLike | undefined,
  tokenNameResolver: TokenNameResolver,
): TokenClassification | undefined {
  if (token === "COMMENT") {
    return { type: "comment" };
  }
  if (token === "TEXT") {
    return { type: "string" };
  }
  if (keywordTokens.has(token)) {
    return { type: "keyword", modifiers: declarationKeywordTokens.has(token) ? ["declaration"] : [] };
  }
  if (typeTokens.has(token)) {
    return { type: "type" };
  }
  if (annotationTokens.has(token)) {
    return { type: "annotation" };
  }
  if (token === "ANNOTATION_VALUE") {
    return { type: "string" };
  }
  if (token === "OPERATOR_IDENTIFIER") {
    return { type: "operator" };
  }
  if (projectionEndpointTokens.has(token) || projectionDereferenceTokens.has(token)) {
    return { type: "variable" };
  }
  if (neutralSymbolTokens.has(token)) {
    return { type: "operator" };
  }
  if (token === "IDENTIFIER") {
    const nextName = next === undefined ? undefined : tokenName(tokenNameResolver, tokenType(next));
    if (next !== undefined && tokenLine(current) === tokenLine(next) && (nextName === "EQ" || nextName === "COLON")) {
      return { type: "property" };
    }
    return { type: "variable" };
  }
  return undefined;
}

function nextVisibleToken(
  tokens: readonly AntlrTokenLike[],
  startIndex: number,
  tokenNameResolver: TokenNameResolver,
): AntlrTokenLike | undefined {
  for (let index = startIndex + 1; index < tokens.length; index++) {
    const token = tokens[index]!;
    const name = tokenName(tokenNameResolver, tokenType(token));
    if (!isTechnicalTokenName(name)) {
      return token;
    }
  }
  return undefined;
}

function isTechnicalTokenName(token: string): boolean {
  return token === "EOF"
    || token === "EOL"
    || token === "INDENT"
    || token === "DEDENT"
    || token === "WRAP"
    || token === "UNWRAP"
    || token === "WHITESPACE"
    || token === "VALUE_EOL";
}
