import type {
  CompletionDocumentation,
  LanguageSnapshot,
  LinkedElement,
  LinkedFlow,
  LinkedFlowParticipant,
  LinkedImport,
  LinkProjectResult,
  SourceLocation,
  TypeDefinition,
} from "./contracts.js";
import { elementCompletionDocumentation } from "./completion-documentation.js";
import { coreLanguageSnapshot } from "./core-snapshot.js";

export interface ProjectStructureLocation {
  readonly source: string;
  readonly line: number;
  readonly column: number;
}

export interface ProjectStructureDeclaration extends ProjectStructureLocation {
  readonly id: string;
  readonly kind: "context" | "flow" | "element" | "import";
  readonly constructor: string;
  readonly type?: string;
  readonly synthetic?: boolean;
  readonly deploymentUseNames?: readonly string[];
  readonly deploymentEnvironments?: readonly string[];
  readonly documentation?: CompletionDocumentation;
  readonly children: readonly ProjectStructureDeclaration[];
}

export interface ProjectStructure {
  readonly schemaVersion: "project-structure.v1";
  readonly contexts: readonly ProjectStructureDeclaration[];
  readonly flows?: readonly ProjectStructureDeclaration[];
}

export interface TypeHierarchyNode {
  readonly id: string;
  readonly kind: "type";
  readonly extends?: string;
  readonly origin: "language" | "project";
  readonly operator: boolean;
  readonly declaration?: ProjectStructureLocation;
  readonly children: readonly TypeHierarchyNode[];
}

export interface TypeHierarchyVisibility {
  readonly includeLanguageTypes: boolean;
  readonly includeOperators: boolean;
  readonly excludeIds?: ReadonlySet<string>;
}

export function buildProjectStructure(result: LinkProjectResult): ProjectStructure {
  const childrenByParent = new Map<string, LinkedElement[]>();
  for (const element of result.elements) {
    if (element.anonymous || element.parent === undefined) {
      continue;
    }
    const children = childrenByParent.get(element.parent) ?? [];
    children.push(element);
    childrenByParent.set(element.parent, children);
  }

  const importsBySource = new Map<string, LinkedImport[]>();
  for (const item of result.imports) {
    const imports = importsBySource.get(item.sourceIdentity) ?? [];
    imports.push(item);
    importsBySource.set(item.sourceIdentity, imports);
  }
  const elementsById = new Map(result.elements.map((element) => [element.id, element]));

  return {
    schemaVersion: "project-structure.v1",
    flows: result.flows.map((flow) => flowDeclaration(flow, elementsById, result.presentations)),
    contexts: result.contexts.map((context) => ({
      id: context.id,
      kind: "context",
      constructor: context.type,
      type: context.type,
      ...structureLocation(context.declaration, context.sourceIdentity),
      ...(context.synthetic === true ? { synthetic: true } : {}),
      children: [
        ...(importsBySource.get(context.sourceIdentity) ?? [])
          .map((item) => importDeclaration(item, elementsById, result.presentations)),
        ...elementDeclarations(
          result.elements.filter((element) =>
            element.context === context.id && element.parent === undefined && !element.anonymous
          ),
          childrenByParent,
          result.presentations,
        ),
      ],
    })),
  };
}

export function filterProjectStructure(
  structure: ProjectStructure,
  options: { readonly includeSyntheticContexts: boolean },
): ProjectStructure {
  return {
    ...structure,
    contexts: options.includeSyntheticContexts
      ? structure.contexts
      : structure.contexts.filter((context) => context.synthetic !== true),
  };
}

export function buildTypeHierarchy(snapshot: LanguageSnapshot): readonly TypeHierarchyNode[] {
  const languageTypeNames = new Set(coreLanguageSnapshot.types.map((type) => type.name));
  const typesByName = new Map(snapshot.types.map((type) => [type.name, type]));
  const operatorTypes = new Set(snapshot.operators.map((operator) => operator.ownerType));
  return hierarchyFromNodes(snapshot.types.map((type) => ({
    id: type.name,
    kind: "type" as const,
    ...(type.baseType === undefined ? {} : { extends: type.baseType }),
    origin: languageTypeNames.has(type.name) ? "language" as const : "project" as const,
    operator: isOperatorType(type, typesByName, operatorTypes),
    ...(type.declaration === undefined ? {} : { declaration: structureLocation(type.declaration, type.declaration.sourceName) }),
    children: [],
  })));
}

export function filterTypeHierarchy(
  hierarchy: readonly TypeHierarchyNode[],
  visibility: TypeHierarchyVisibility,
): readonly TypeHierarchyNode[] {
  const visible = flattenTypeHierarchy(hierarchy).filter((type) => {
    if (visibility.excludeIds?.has(type.id) === true) {
      return false;
    }
    if (type.origin === "project") {
      return true;
    }
    return type.operator ? visibility.includeOperators : visibility.includeLanguageTypes;
  });
  return hierarchyFromNodes(visible);
}

export function completionDeploymentEnvironments(element: LinkedElement) {
  const deployments = element.attributes.appliesTo;
  return {
    ...(element.deploymentUseNames && { deploymentUseNames: element.deploymentUseNames }),
    ...(deployments?.length && { deploymentEnvironments: [...new Set(deployments.map((id) => id.split("/", 1)[0]!))] }),
  };
}

function elementDeclarations(
  elements: readonly LinkedElement[],
  childrenByParent: ReadonlyMap<string, readonly LinkedElement[]>,
  presentations: LinkProjectResult["presentations"],
): readonly ProjectStructureDeclaration[] {
  return elements.map((element) => {
    const documentation = elementCompletionDocumentation(element, presentations);
    return {
      id: element.localId,
      kind: "element",
      constructor: element.constructor,
      type: element.type,
      ...completionDeploymentEnvironments(element),
      ...structureLocation(element.declaration, element.sourceIdentity),
      ...(element.synthetic === true ? { synthetic: true } : {}),
      ...(documentation === undefined ? {} : { documentation }),
      children: elementDeclarations(childrenByParent.get(element.id) ?? [], childrenByParent, presentations),
    };
  });
}

function importDeclaration(
  item: LinkedImport,
  elementsById: ReadonlyMap<string, LinkedElement>,
  presentations: LinkProjectResult["presentations"],
): ProjectStructureDeclaration {
  const imported = elementsById.get(item.target);
  const documentation = imported === undefined
    ? undefined
    : elementCompletionDocumentation(imported, presentations);
  return {
    id: item.alias,
    kind: "import",
    constructor: "import",
    ...(imported === undefined ? {} : { type: imported.type, ...completionDeploymentEnvironments(imported) }),
    ...structureLocation(item.declaration, item.sourceIdentity),
    ...(documentation === undefined ? {} : { documentation }),
    children: [],
  };
}

function flowDeclaration(
  flow: LinkedFlow,
  elementsById: ReadonlyMap<string, LinkedElement>,
  presentations: LinkProjectResult["presentations"],
): ProjectStructureDeclaration {
  const name = flow.attributes.name?.[0];
  const description = flow.attributes.description?.[0];
  return {
    id: flow.id,
    kind: "flow",
    constructor: "flow",
    type: "Flow",
    ...structureLocation(flow.declaration, flow.sourceIdentity),
    ...((name === undefined && description === undefined) ? {} : {
      documentation: {
        header: name ?? flow.id,
        ...(description === undefined ? {} : { body: description }),
      },
    }),
    children: flow.participants.map((participant) =>
      flowParticipantDeclaration(participant, elementsById, presentations)),
  };
}

function flowParticipantDeclaration(
  participant: LinkedFlowParticipant,
  elementsById: ReadonlyMap<string, LinkedElement>,
  presentations: LinkProjectResult["presentations"],
): ProjectStructureDeclaration {
  const imported = participant.elementId === undefined ? undefined : elementsById.get(participant.elementId);
  const documentation = imported === undefined
    ? undefined
    : elementCompletionDocumentation(imported, presentations);
  return {
    id: participant.localId,
    kind: participant.kind === "imported" ? "import" : "element",
    constructor: participant.kind === "imported" ? "import" : participant.constructor,
    type: participant.type,
    ...structureLocation(participant.declaration, participant.sourceIdentity),
    ...(documentation === undefined ? {} : { documentation }),
    children: [],
  };
}

function structureLocation(declaration: SourceLocation | undefined, fallbackSource: string): ProjectStructureLocation {
  return {
    source: declaration?.sourceName ?? fallbackSource,
    line: declaration?.line ?? 1,
    column: declaration?.column ?? 1,
  };
}

function isOperatorType(
  type: TypeDefinition,
  typesByName: ReadonlyMap<string, TypeDefinition>,
  operatorTypes: ReadonlySet<string>,
): boolean {
  let current: TypeDefinition | undefined = type;
  while (current !== undefined) {
    if (operatorTypes.has(current.name)) {
      return true;
    }
    current = current.baseType === undefined ? undefined : typesByName.get(current.baseType);
  }
  return false;
}

function flattenTypeHierarchy(hierarchy: readonly TypeHierarchyNode[]): readonly TypeHierarchyNode[] {
  return hierarchy.flatMap((type) => [type, ...flattenTypeHierarchy(type.children)]);
}

function hierarchyFromNodes(nodes: readonly TypeHierarchyNode[]): readonly TypeHierarchyNode[] {
  const sorted = [...nodes].sort((left, right) => left.id.localeCompare(right.id));
  const knownTypes = new Set(sorted.map((type) => type.id));
  const childrenByBase = new Map<string, TypeHierarchyNode[]>();
  for (const type of sorted) {
    if (type.extends === undefined || !knownTypes.has(type.extends)) {
      continue;
    }
    const children = childrenByBase.get(type.extends) ?? [];
    children.push(type);
    childrenByBase.set(type.extends, children);
  }
  const withChildren = (type: TypeHierarchyNode): TypeHierarchyNode => ({
    ...type,
    children: (childrenByBase.get(type.id) ?? []).map(withChildren),
  });
  return sorted
    .filter((type) => type.extends === undefined || !knownTypes.has(type.extends))
    .map(withChildren);
}
