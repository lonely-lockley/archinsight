import type {
  FlowDeploymentParticipation,
  FlowEdgeParticipation,
  FlowInfrastructureExposure,
  FlowInteractionRealization,
  LinkedContext,
  LinkedEdge,
  LinkedElement,
  LinkedFlow,
  LinkedFlowInteraction,
} from "./contracts.js";
import { ATTRIBUTE_CAPABILITIES, TYPE_CAPABILITIES } from "./semantic-capabilities.js";
import { linkedOpaqueId } from "./linked-edge-id.js";

export interface FlowDeploymentIndexes {
  readonly deploymentEdges: Readonly<Record<string, LinkedEdge>>;
  readonly participationsByDeploymentEdge: Readonly<Record<string, readonly FlowDeploymentParticipation[]>>;
  readonly exposuresByInfrastructure: Readonly<Record<string, readonly FlowInfrastructureExposure[]>>;
  readonly realizationsByFlow: Readonly<Record<string, readonly FlowInteractionRealization[]>>;
}

type FlowDeploymentParticipationDraft = Omit<FlowDeploymentParticipation,
  "physicalOrder" | "physicalTraversalDirection" | "physicalContinuousFromPrevious">;

export function buildFlowDeploymentIndexes(
  contexts: readonly LinkedContext[],
  elements: readonly LinkedElement[],
  edges: readonly LinkedEdge[],
  flows: readonly LinkedFlow[],
): FlowDeploymentIndexes {
  if (flows.length === 0) {
    return {
      deploymentEdges: {},
      participationsByDeploymentEdge: {},
      exposuresByInfrastructure: {},
      realizationsByFlow: {},
    };
  }
  const elementsById = new Map(elements.map((element) => [element.id, element]));
  const environmentContexts = new Set(contexts
    .filter((context) => context.capabilities?.includes(TYPE_CAPABILITIES.environment) === true)
    .map((context) => context.id));
  const logicalEdgesByEndpoints = new Map<string, LinkedEdge[]>();
  for (const edge of edges) {
    if (edge.projected === true) continue;
    const values = logicalEdgesByEndpoints.get(endpointKey(edge.source, edge.target)) ?? [];
    values.push(edge);
    logicalEdgesByEndpoints.set(endpointKey(edge.source, edge.target), values);
  }
  const interactionsByLogicalEdge = new Map<string, Array<{ flow: LinkedFlow; interaction: LinkedFlowInteraction }>>();
  for (const flow of flows) {
    for (const interaction of flow.interactions) {
      if (interaction.conformance !== "matched") continue;
      for (const edgeId of interaction.matchedEdgeIds) {
        const values = interactionsByLogicalEdge.get(edgeId) ?? [];
        values.push({ flow, interaction });
        interactionsByLogicalEdge.set(edgeId, values);
      }
    }
  }

  const participationsByDeploymentEdge = new Map<string, FlowDeploymentParticipationDraft[]>();
  const exposuresByInfrastructure = new Map<string, FlowInfrastructureExposure[]>();
  const participationIdentities = new Map<string, Set<string>>();
  const exposureIdentities = new Map<string, Set<string>>();
  const deploymentEdges = new Map<string, LinkedEdge>();
  const deploymentTraversalStarts = new Map<string, string>();
  const deploymentUseEdges = new Map<string, LinkedEdge[]>();
  for (const edge of edges) {
    if (edge.projected !== true || edge.projectionRoot === undefined) continue;
    const owner = edge.target === edge.projectionRoot
      ? edge.source
      : edge.source === edge.projectionRoot
        ? edge.target
        : undefined;
    if (owner === undefined) continue;
    const key = deploymentUseEdgeKey(owner, edge.projectionRoot);
    const values = deploymentUseEdges.get(key) ?? [];
    values.push(edge);
    deploymentUseEdges.set(key, values);
  }
  for (const flow of flows) {
    const participantsById = new Map(flow.participants.map((participant) => [participant.id, participant]));
    for (const interaction of flow.interactions) {
      if (interaction.conformance !== "deployment") continue;
      const bound = [participantsById.get(interaction.left), participantsById.get(interaction.right)]
        .find((participant) => participant?.deploymentUse !== undefined);
      const binding = bound?.deploymentUse;
      const owner = binding === undefined ? undefined : elementsById.get(binding.ownerElementId);
      if (bound === undefined || binding === undefined || owner === undefined) continue;
      for (const use of owner.deploymentUses?.filter((candidate) => candidate.names.includes(binding.selector)) ?? []) {
        const existingEdges = deploymentUseEdges.get(deploymentUseEdgeKey(owner.id, use.infrastructureId)) ?? [];
        const matchingEdges = existingEdges.length > 0
          ? existingEdges
          : [syntheticDeploymentUseEdge(owner, use.infrastructureId)];
        for (const edge of matchingEdges) {
          if (existingEdges.length === 0) deploymentEdges.set(edge.id, edge);
          const environment = use.environment ?? elementEnvironment(elementsById.get(use.infrastructureId), environmentContexts);
          appendUnique(participationsByDeploymentEdge, participationIdentities, edge.id, {
            ...participation(flow, interaction),
            deploymentEdgeId: edge.id,
            ...(environment === undefined ? {} : { environment }),
          }, deploymentParticipationKey);
          deploymentTraversalStarts.set(
            `${interaction.id}\0${environment ?? ""}`,
            interaction.traversalSource === bound.id ? use.infrastructureId : interaction.traversalSource,
          );
          appendUnique(exposuresByInfrastructure, exposureIdentities, use.infrastructureId, {
            ...participation(flow, interaction),
            infrastructureId: use.infrastructureId,
            kind: "use",
            conformance: interaction.conformance,
            deploymentEdgeId: edge.id,
            ...(environment === undefined ? {} : { environment }),
            evidencePath: [owner.id, use.infrastructureId],
          }, exposureKey);
        }
      }
    }
  }
  for (const edge of edges) {
    if (edge.projected !== true) continue;
    const logicalEdgeIds = projectedLogicalEdgeIds(edge, logicalEdgesByEndpoints);
    const environments = edgeEnvironments(edge, elementsById, environmentContexts);
    const effectiveEnvironments = environments.length === 0 ? [undefined] : environments;
    const infrastructureElements = edgeInfrastructure(edge, elementsById);
    for (const logicalEdgeId of logicalEdgeIds) {
      for (const { flow, interaction } of interactionsByLogicalEdge.get(logicalEdgeId) ?? []) {
        for (const environment of effectiveEnvironments) {
          appendUnique(participationsByDeploymentEdge, participationIdentities, edge.id, {
            ...participation(flow, interaction),
            logicalEdgeId,
            deploymentEdgeId: edge.id,
            ...(environment === undefined ? {} : { environment }),
          }, deploymentParticipationKey);
        }
        for (const infrastructure of infrastructureElements) {
          const environment = elementEnvironment(infrastructure, environmentContexts);
          appendUnique(exposuresByInfrastructure, exposureIdentities, infrastructure.id, {
            ...participation(flow, interaction),
            infrastructureId: infrastructure.id,
            kind: "route",
            conformance: interaction.conformance,
            logicalEdgeId,
            deploymentEdgeId: edge.id,
            ...(environment === undefined ? {} : { environment }),
            evidencePath: [edge.source, edge.target],
          }, exposureKey);
        }
      }
    }
  }

  const endpointInfrastructureById = new Map<string, ReturnType<typeof endpointInfrastructure>>();
  for (const flow of flows) {
    for (const interaction of flow.interactions) {
      if (interaction.conformance === "local" || interaction.conformance === "deployment" || interaction.conformance === "unresolved") continue;
      for (const logicalEdgeId of interaction.matchedEdgeIds.length === 0 ? [undefined] : interaction.matchedEdgeIds) {
        for (const endpoint of [interaction.logicalSource, interaction.logicalTarget]) {
          let endpointInfrastructureItems = endpointInfrastructureById.get(endpoint);
          if (endpointInfrastructureItems === undefined) {
            endpointInfrastructureItems = endpointInfrastructure(endpoint, elementsById);
            endpointInfrastructureById.set(endpoint, endpointInfrastructureItems);
          }
          for (const { owner, infrastructure, kind } of endpointInfrastructureItems) {
            const environment = elementEnvironment(infrastructure, environmentContexts);
            appendUnique(exposuresByInfrastructure, exposureIdentities, infrastructure.id, {
              ...participation(flow, interaction),
              infrastructureId: infrastructure.id,
              kind,
              conformance: interaction.conformance,
              ...(logicalEdgeId === undefined ? {} : { logicalEdgeId }),
              ...(environment === undefined ? {} : { environment }),
              evidencePath: unique([endpoint, owner.id, infrastructure.id]),
            }, exposureKey);
          }
        }
      }
    }
  }

  const orderedParticipationsByDeploymentEdge = orderDeploymentParticipations(
    participationsByDeploymentEdge,
    flows,
    [...edges, ...deploymentEdges.values()],
    elementsById,
    deploymentTraversalStarts,
  );
  const deploymentParticipations = [...orderedParticipationsByDeploymentEdge.values()].flat();
  const infrastructureExposures = [...exposuresByInfrastructure.values()].flat();
  const deploymentByInteraction = groupByInteraction(deploymentParticipations);
  const exposuresByInteraction = groupByInteraction(infrastructureExposures);
  const realizationsByFlow = new Map<string, FlowInteractionRealization[]>();
  const realizationIdentities = new Map<string, Set<string>>();
  for (const flow of flows) {
    for (const interaction of flow.interactions) {
      if (interaction.conformance === "local" || interaction.conformance === "unresolved") continue;
      const base = participation(flow, interaction);
      const physical = deploymentByInteraction.get(interaction.id) ?? [];
      const exposures = exposuresByInteraction.get(interaction.id) ?? [];
      const environments = unique([
        ...physical.map((item) => item.environment),
        ...exposures.map((item) => item.environment),
      ].filter((value): value is string => value !== undefined)).sort();
      const effectiveEnvironments: Array<string | undefined> = environments.length === 0 ? [undefined] : environments;
      for (const environment of effectiveEnvironments) {
        const environmentPhysical = physical.filter((item) => item.environment === environment);
        const environmentExposures = exposures.filter((item) => item.environment === environment);
        const mapped = (interaction.conformance === "matched" || interaction.conformance === "deployment")
          && environmentPhysical.length > 0;
        const reason = realizationReason(interaction, mapped);
        const realization: FlowInteractionRealization = {
          ...base,
          conformance: interaction.conformance,
          ...(environment === undefined ? {} : { environment }),
          status: mapped ? "mapped" : "unmapped",
          ...(reason === undefined ? {} : { reason }),
          logicalEdgeIds: [...interaction.matchedEdgeIds],
          deploymentEdgeIds: unique([...environmentPhysical]
            .sort((left, right) => left.physicalOrder - right.physicalOrder)
            .map((item) => item.deploymentEdgeId)),
          infrastructureIds: unique(environmentExposures.map((item) => item.infrastructureId)).sort(),
        };
        appendUnique(realizationsByFlow, realizationIdentities, flow.id, realization, realizationKey);
      }
    }
  }

  return {
    deploymentEdges: Object.fromEntries([...deploymentEdges.entries()].sort(([left], [right]) => left.localeCompare(right))),
    participationsByDeploymentEdge: recordOfSorted(orderedParticipationsByDeploymentEdge, compareDeploymentParticipation),
    exposuresByInfrastructure: recordOfSorted(exposuresByInfrastructure, compareExposure),
    realizationsByFlow: recordOfSorted(realizationsByFlow, compareRealization),
  };
}

function syntheticDeploymentUseEdge(owner: LinkedElement, infrastructureId: string): LinkedEdge {
  return {
    id: linkedOpaqueId("flow-deployment-use-edge", [owner.id, infrastructureId]),
    source: owner.id,
    target: infrastructureId,
    originSource: owner.id,
    originTarget: owner.id,
    projectionOrigins: [{ source: owner.id, target: owner.id }],
    projectionRoot: infrastructureId,
    operator: "->",
    type: "Wire",
    sourceIdentity: owner.sourceIdentity,
    attributes: {},
    projected: true,
  };
}

function orderDeploymentParticipations(
  participationsByDeploymentEdge: ReadonlyMap<string, readonly FlowDeploymentParticipationDraft[]>,
  flows: readonly LinkedFlow[],
  edges: readonly LinkedEdge[],
  elementsById: ReadonlyMap<string, LinkedElement>,
  deploymentTraversalStarts: ReadonlyMap<string, string>,
): Map<string, FlowDeploymentParticipation[]> {
  const edgesById = new Map(edges.map((edge, index) => [edge.id, { edge, index }]));
  const interactionsById = new Map(flows.flatMap((flow) =>
    flow.interactions.map((interaction) => [interaction.id, interaction] as const)
  ));
  const grouped = new Map<string, FlowDeploymentParticipationDraft[]>();
  for (const participations of participationsByDeploymentEdge.values()) {
    for (const participation of participations) {
      const key = `${participation.interactionId}\0${participation.environment ?? ""}`;
      const values = grouped.get(key) ?? [];
      values.push(participation);
      grouped.set(key, values);
    }
  }
  const result = new Map<string, FlowDeploymentParticipation[]>();
  for (const values of grouped.values()) {
    const interaction = interactionsById.get(values[0]!.interactionId);
    if (interaction === undefined) continue;
    const remaining = [...values].sort((left, right) =>
      (edgesById.get(left.deploymentEdgeId)?.index ?? Number.MAX_SAFE_INTEGER)
        - (edgesById.get(right.deploymentEdgeId)?.index ?? Number.MAX_SAFE_INTEGER)
    );
    let current = physicalTraversalEndpoint(
      deploymentTraversalStarts.get(`${interaction.id}\0${values[0]!.environment ?? ""}`) ?? interaction.traversalSource,
      remaining.flatMap(({ deploymentEdgeId }) => {
        const edge = edgesById.get(deploymentEdgeId)?.edge;
        return edge === undefined ? [] : [edge];
      }),
      elementsById,
    );
    let continuous = false;
    let physicalOrder = 1;
    while (remaining.length > 0) {
      const connectedIndex = remaining.findIndex((participation) => {
        const edge = edgesById.get(participation.deploymentEdgeId)?.edge;
        return edge?.source === current || edge?.target === current;
      });
      const selectedIndex = connectedIndex < 0 ? 0 : connectedIndex;
      const selected = remaining.splice(selectedIndex, 1)[0]!;
      const edge = edgesById.get(selected.deploymentEdgeId)?.edge;
      if (edge === undefined) continue;
      const physicalTraversalDirection = connectedIndex < 0 || edge.source === current
        ? "forward" as const
        : "reverse" as const;
      const ordered: FlowDeploymentParticipation = {
        ...selected,
        physicalOrder,
        physicalTraversalDirection,
        physicalContinuousFromPrevious: continuous && connectedIndex >= 0,
      };
      const target = result.get(selected.deploymentEdgeId) ?? [];
      target.push(ordered);
      result.set(selected.deploymentEdgeId, target);
      current = physicalTraversalDirection === "forward" ? edge.target : edge.source;
      continuous = true;
      physicalOrder += 1;
    }
  }
  return result;
}

function deploymentUseEdgeKey(ownerId: string, infrastructureId: string): string {
  return `${ownerId}\0${infrastructureId}`;
}

function physicalTraversalEndpoint(
  endpoint: string,
  routeEdges: readonly LinkedEdge[],
  elementsById: ReadonlyMap<string, LinkedElement>,
): string {
  const routeEndpoints = new Set(routeEdges.flatMap((edge) => [edge.source, edge.target]));
  const visited = new Set<string>();
  let current: string | undefined = endpoint;
  while (current !== undefined && !visited.has(current)) {
    if (routeEndpoints.has(current)) return current;
    visited.add(current);
    current = elementsById.get(current)?.parent;
  }
  return endpoint;
}

function participation(flow: LinkedFlow, interaction: LinkedFlowInteraction): FlowEdgeParticipation {
  return {
    flowId: flow.id,
    interactionId: interaction.id,
    ordinal: interaction.ordinal,
    traversalDirection: interaction.traversalDirection,
  };
}

function projectedLogicalEdgeIds(
  edge: LinkedEdge,
  logicalEdgesByEndpoints: ReadonlyMap<string, readonly LinkedEdge[]>,
): readonly string[] {
  const explicit = unique((edge.projectionOrigins ?? []).flatMap((origin) =>
    origin.logicalEdgeId === undefined ? [] : [origin.logicalEdgeId]
  ));
  if (explicit.length > 0) return explicit;
  return unique((edge.projectionOrigins ?? []).flatMap((origin) =>
    (logicalEdgesByEndpoints.get(endpointKey(origin.source, origin.target)) ?? []).map((candidate) => candidate.id)
  ));
}

function edgeEnvironments(
  edge: LinkedEdge,
  elementsById: ReadonlyMap<string, LinkedElement>,
  environmentContexts: ReadonlySet<string>,
): readonly string[] {
  return unique([
    edge.source,
    edge.target,
    edge.projectionRoot,
    edge.sourcePlacement,
    edge.targetPlacement,
  ].flatMap((id) => {
    if (id === undefined) return [];
    const environment = elementEnvironment(elementsById.get(id), environmentContexts);
    return environment === undefined ? [] : [environment];
  })).sort();
}

function edgeInfrastructure(
  edge: LinkedEdge,
  elementsById: ReadonlyMap<string, LinkedElement>,
): readonly LinkedElement[] {
  return uniqueById([edge.source, edge.target].flatMap((id) => infrastructureLineage(id, elementsById)));
}

function infrastructureLineage(
  id: string,
  elementsById: ReadonlyMap<string, LinkedElement>,
): readonly LinkedElement[] {
  const result: LinkedElement[] = [];
  const visited = new Set<string>();
  let current = elementsById.get(id);
  while (current !== undefined && !visited.has(current.id)) {
    visited.add(current.id);
    if (current.capabilities?.includes(TYPE_CAPABILITIES.infrastructure) === true) result.push(current);
    current = current.parent === undefined ? undefined : elementsById.get(current.parent);
  }
  return result;
}

function endpointInfrastructure(
  endpoint: string,
  elementsById: ReadonlyMap<string, LinkedElement>,
): readonly { readonly owner: LinkedElement; readonly infrastructure: LinkedElement; readonly kind: "placement" | "use" }[] {
  const result: Array<{ owner: LinkedElement; infrastructure: LinkedElement; kind: "placement" | "use" }> = [];
  const visited = new Set<string>();
  let current = elementsById.get(endpoint);
  while (current !== undefined && !visited.has(current.id)) {
    visited.add(current.id);
    for (const [capability, kind] of [
      [ATTRIBUTE_CAPABILITIES.placementOwner, "placement"],
      [ATTRIBUTE_CAPABILITIES.infrastructureUses, "use"],
    ] as const) {
      for (const target of current.semanticAttributes?.[capability] ?? []) {
        for (const infrastructure of infrastructureLineage(target, elementsById)) {
          result.push({ owner: current, infrastructure, kind });
        }
      }
    }
    current = current.parent === undefined ? undefined : elementsById.get(current.parent);
  }
  return result;
}

function elementEnvironment(
  element: LinkedElement | undefined,
  environmentContexts: ReadonlySet<string>,
): string | undefined {
  if (element === undefined) return undefined;
  if (element.infrastructureEnvironment !== undefined) return element.infrastructureEnvironment;
  return environmentContexts.has(element.context) ? element.context : undefined;
}

function realizationReason(
  interaction: LinkedFlowInteraction,
  mapped: boolean,
): FlowInteractionRealization["reason"] | undefined {
  if (mapped) return undefined;
  if (interaction.conformance === "missing") return "missing-wire";
  if (interaction.conformance === "ambiguous") return "ambiguous-wire";
  return "missing-deployment-projection";
}

function endpointKey(source: string, target: string): string {
  return `${source}\0${target}`;
}

function appendUnique<T>(
  target: Map<string, T[]>,
  identities: Map<string, Set<string>>,
  key: string,
  value: T,
  identity: (item: T) => string,
): void {
  const values = target.get(key) ?? [];
  const knownIdentities = identities.get(key) ?? new Set<string>();
  const valueKey = identity(value);
  if (!knownIdentities.has(valueKey)) {
    values.push(value);
    knownIdentities.add(valueKey);
  }
  target.set(key, values);
  identities.set(key, knownIdentities);
}

function recordOfSorted<T>(
  values: ReadonlyMap<string, readonly T[]>,
  compare: (left: T, right: T) => number,
): Readonly<Record<string, readonly T[]>> {
  return Object.fromEntries([...values.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, items]) => [key, [...items].sort(compare)]));
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}

function uniqueById(values: readonly LinkedElement[]): LinkedElement[] {
  return [...new Map(values.map((value) => [value.id, value])).values()];
}

function groupByInteraction<T extends FlowEdgeParticipation>(values: readonly T[]): ReadonlyMap<string, readonly T[]> {
  const result = new Map<string, T[]>();
  for (const value of values) {
    const items = result.get(value.interactionId) ?? [];
    items.push(value);
    result.set(value.interactionId, items);
  }
  return result;
}

function deploymentParticipationKey(value: FlowDeploymentParticipationDraft): string {
  return [value.interactionId, value.logicalEdgeId, value.deploymentEdgeId, value.environment ?? ""].join("\0");
}

function exposureKey(value: FlowInfrastructureExposure): string {
  return [
    value.interactionId,
    value.infrastructureId,
    value.kind,
    value.logicalEdgeId ?? "",
    value.deploymentEdgeId ?? "",
    value.environment ?? "",
    ...value.evidencePath,
  ].join("\0");
}

function realizationKey(value: FlowInteractionRealization): string {
  return [value.interactionId, value.environment ?? ""].join("\0");
}

function compareBase(left: FlowEdgeParticipation, right: FlowEdgeParticipation): number {
  return left.flowId.localeCompare(right.flowId)
    || left.ordinal - right.ordinal
    || left.interactionId.localeCompare(right.interactionId);
}

function compareDeploymentParticipation(left: FlowDeploymentParticipation, right: FlowDeploymentParticipation): number {
  return compareBase(left, right)
    || (left.environment ?? "").localeCompare(right.environment ?? "")
    || (left.logicalEdgeId ?? "").localeCompare(right.logicalEdgeId ?? "");
}

function compareExposure(left: FlowInfrastructureExposure, right: FlowInfrastructureExposure): number {
  return compareBase(left, right)
    || (left.environment ?? "").localeCompare(right.environment ?? "")
    || left.kind.localeCompare(right.kind)
    || (left.deploymentEdgeId ?? "").localeCompare(right.deploymentEdgeId ?? "");
}

function compareRealization(left: FlowInteractionRealization, right: FlowInteractionRealization): number {
  return compareBase(left, right)
    || (left.environment ?? "").localeCompare(right.environment ?? "");
}
