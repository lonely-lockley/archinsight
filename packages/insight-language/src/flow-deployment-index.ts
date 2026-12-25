import type {
  FlowDeploymentParticipation,
  FlowEdgeParticipation,
  FlowInfrastructureExposure,
  FlowInfrastructureRoute,
  FlowInteractionRealization,
  LinkedEdge,
  LinkedElement,
  LinkedFlow,
  LinkedFlowInteraction,
  LinkProjectResult,
} from "./contracts.js";
import { ATTRIBUTE_CAPABILITIES, TYPE_CAPABILITIES } from "./semantic-capabilities.js";
import { linkedOpaqueId } from "./linked-edge-id.js";
import { flowRouteId } from "./flow-render-identity.js";

export interface FlowStep {
  readonly flow: LinkedFlow;
  readonly interaction: LinkedFlowInteraction;
}

type FlowDeploymentParticipationDraft = Omit<FlowDeploymentParticipation,
  "physicalOrder" | "physicalTraversalDirection" | "physicalContinuousFromPrevious">;

interface ProjectedHop {
  readonly edge: LinkedEdge;
  readonly environments: readonly (string | undefined)[];
  readonly logicalEdgeIds: readonly string[];
  readonly infrastructure: readonly LinkedElement[];
}

interface BoundHop {
  readonly edge: LinkedEdge;
  readonly environment: string | undefined;
  readonly infrastructureId: string;
}

interface Binding {
  readonly ownerId: string;
  readonly hops: readonly BoundHop[];
}

const indexes = new WeakMap<LinkProjectResult, FlowIndex>();

export function flowIndex(result: LinkProjectResult): FlowIndex {
  let index = indexes.get(result);
  if (index === undefined) {
    index = new FlowIndex(result);
    indexes.set(result, index);
  }
  return index;
}

/** Indexes canonical steps and topology independently. Joins are scoped to a reader's request. */
class FlowIndex {
  private readonly elementsById: ReadonlyMap<string, LinkedElement>;
  private readonly environmentContexts: ReadonlySet<string>;
  private readonly stepsByLogicalEdge = new Map<string, FlowStep[]>();
  private readonly stepsByEndpoint = new Map<string, FlowStep[]>();
  private readonly routesByLogicalEdge = new Map<string, ProjectedHop[]>();
  private readonly routesByInfrastructure = new Map<string, ProjectedHop[]>();
  private readonly projectedById = new Map<string, ProjectedHop>();
  private readonly bindingsByEdge = new Map<string, FlowStep[][]>();
  private readonly bindingsByInfrastructure = new Map<string, FlowStep[][]>();
  private readonly boundSteps = new Map<string, { readonly binding: Binding; readonly participantId: string }>();
  private readonly edgeOrder = new Map<string, number>();
  private readonly infrastructureByEndpoint = new Map<string, ReturnType<typeof endpointInfrastructure>>();
  private readonly routeIds = new Map<string, string>();
  private readonly representativeLists = new WeakMap<readonly FlowStep[], readonly FlowStep[]>();
  private readonly participantsByFlow = new WeakMap<LinkedFlow, ReadonlyMap<string, LinkedFlow["participants"][number]>>();
  private stepsByRoute?: ReadonlyMap<string, readonly FlowStep[]>;
  private endpointInfrastructureIndex?: ReadonlyMap<string, readonly string[]>;
  readonly syntheticEdges = new Map<string, LinkedEdge>();

  constructor(private readonly result: LinkProjectResult) {
    this.elementsById = new Map(result.elements.map((element) => [element.id, element]));
    this.environmentContexts = new Set(result.contexts
      .filter((context) => context.capabilities?.includes(TYPE_CAPABILITIES.environment) === true)
      .map((context) => context.id));
    if (!result.flows?.length) return;

    const logicalEdgesByEndpoints = new Map<string, LinkedEdge[]>();
    const useEdges = new Map<string, LinkedEdge[]>();
    result.edges.forEach((edge, index) => {
      this.edgeOrder.set(edge.id, index);
      if (edge.projected !== true) {
        addToIndex(logicalEdgesByEndpoints, endpointKey(edge.source, edge.target), edge);
      }
      if (edge.projected !== true || edge.projectionRoot === undefined) return;
      const owner = edge.target === edge.projectionRoot ? edge.source
        : edge.source === edge.projectionRoot ? edge.target : undefined;
      if (owner !== undefined) addToIndex(useEdges, deploymentUseEdgeKey(owner, edge.projectionRoot), edge);
    });
    for (const edge of result.edges) {
      if (edge.projected !== true) continue;
      const logicalEdgeIds = projectedLogicalEdgeIds(edge, logicalEdgesByEndpoints);
      if (logicalEdgeIds.length === 0) continue;
      const environments = edgeEnvironments(edge, this.elementsById, this.environmentContexts);
      const hop: ProjectedHop = {
        edge,
        environments: environments.length === 0 ? [undefined] : environments,
        logicalEdgeIds,
        infrastructure: edgeInfrastructure(edge, this.elementsById),
      };
      this.projectedById.set(edge.id, hop);
      for (const id of logicalEdgeIds) addToIndex(this.routesByLogicalEdge, id, hop);
      for (const { id } of hop.infrastructure) addToIndex(this.routesByInfrastructure, id, hop);
    }

    const bindingGroups = new Map<string, { readonly binding: Binding; readonly steps: FlowStep[] }>();
    for (const flow of result.flows) {
      const boundParticipants = new Map(flow.participants.filter(({ deploymentUse }) => deploymentUse !== undefined)
        .map((participant) => [participant.id, participant.deploymentUse!]));
      for (const interaction of flow.interactions) {
        const step = { flow, interaction };
        if (interaction.conformance === "local" || interaction.conformance === "unresolved") continue;
        if (interaction.conformance === "deployment") {
          const participantId = boundParticipants.has(interaction.left) ? interaction.left : interaction.right;
          const use = boundParticipants.get(participantId);
          if (use === undefined) continue;
          const key = deploymentUseEdgeKey(use.ownerElementId, use.selector);
          let group = bindingGroups.get(key);
          if (group === undefined) {
            group = { binding: this.resolveBinding(use.ownerElementId, use.selector, useEdges), steps: [] };
            bindingGroups.set(key, group);
            for (const edgeId of new Set(group.binding.hops.map(({ edge }) => edge.id))) {
              addToIndex(this.bindingsByEdge, edgeId, group.steps);
            }
            for (const infrastructureId of new Set(group.binding.hops.map((hop) => hop.infrastructureId))) {
              addToIndex(this.bindingsByInfrastructure, infrastructureId, group.steps);
            }
          }
          group.steps.push(step);
          this.boundSteps.set(interaction.id, { binding: group.binding, participantId });
          continue;
        }
        for (const endpoint of new Set([interaction.logicalSource, interaction.logicalTarget])) {
          addToIndex(this.stepsByEndpoint, endpoint, step);
        }
        if (interaction.conformance === "matched") {
          for (const edgeId of interaction.matchedEdgeIds) addToIndex(this.stepsByLogicalEdge, edgeId, step);
        }
      }
    }
  }

  private resolveBinding(ownerId: string, selector: string, useEdges: ReadonlyMap<string, readonly LinkedEdge[]>): Binding {
    const owner = this.elementsById.get(ownerId);
    const hops: BoundHop[] = [];
    if (owner !== undefined) {
      for (const use of owner.deploymentUses ?? []) {
        if (!use.names.includes(selector)) continue;
        const existing = useEdges.get(deploymentUseEdgeKey(ownerId, use.infrastructureId));
        const environment = use.environment ?? this.environment(use.infrastructureId);
        if (existing !== undefined) {
          for (const edge of existing) hops.push({ edge, environment, infrastructureId: use.infrastructureId });
        } else {
          const edge = syntheticDeploymentUseEdge(owner, use.infrastructureId);
          if (!this.syntheticEdges.has(edge.id)) {
            this.edgeOrder.set(edge.id, this.result.edges.length + this.syntheticEdges.size);
            this.syntheticEdges.set(edge.id, edge);
          }
          hops.push({ edge, environment, infrastructureId: use.infrastructureId });
        }
      }
    }
    return { ownerId, hops };
  }

  private environment(id: string): string | undefined {
    return elementEnvironment(this.elementsById.get(id), this.environmentContexts);
  }

  logicalSteps(edgeId: string): readonly FlowStep[] {
    return this.stepsByLogicalEdge.get(edgeId) ?? [];
  }

  routeId(step: FlowStep): string {
    let id = this.routeIds.get(step.interaction.id);
    if (id === undefined) {
      let participants = this.participantsByFlow.get(step.flow);
      if (participants === undefined) {
        participants = new Map(step.flow.participants.map((participant) => [participant.id, participant]));
        this.participantsByFlow.set(step.flow, participants);
      }
      id = flowRouteId(step.interaction, participants);
      this.routeIds.set(step.interaction.id, id);
    }
    return id;
  }

  private routeGroups(): ReadonlyMap<string, readonly FlowStep[]> {
    if (this.stepsByRoute === undefined) {
      const byRoute = new Map<string, FlowStep[]>();
      for (const flow of this.result.flows) {
        for (const interaction of flow.interactions) {
          if (interaction.conformance === "local" || interaction.conformance === "unresolved") continue;
          const step = { flow, interaction };
          addToIndex(byRoute, this.routeId(step), step);
        }
      }
      this.stepsByRoute = byRoute;
    }
    return this.stepsByRoute;
  }

  routeRepresentatives(): readonly FlowStep[] {
    return [...this.routeGroups().values()].map((steps) => steps[0]!);
  }

  routeSteps(routeId: string): readonly FlowStep[] {
    return this.routeGroups().get(routeId) ?? [];
  }

  usesVisibleDeploymentEdge(step: FlowStep, visibleEdges: ReadonlySet<string>): boolean {
    const binding = this.boundSteps.get(step.interaction.id)?.binding;
    return binding === undefined
      ? step.interaction.matchedEdgeIds.some((id) =>
        this.routesByLogicalEdge.get(id)?.some(({ edge }) => visibleEdges.has(edge.id)) ?? false)
      : binding.hops.some(({ edge }) => visibleEdges.has(edge.id));
  }

  deploymentSteps(edgeId: string): readonly FlowStep[] {
    return [...new Set([
      ...(this.projectedById.get(edgeId)?.logicalEdgeIds.flatMap((id) => this.logicalSteps(id)) ?? []),
      ...(this.bindingsByEdge.get(edgeId)?.flat() ?? []),
    ])];
  }

  deploymentParticipations(step: FlowStep): readonly FlowDeploymentParticipation[] {
    const { interaction } = step;
    const base = participation(step.flow, interaction);
    const bound = this.boundSteps.get(interaction.id);
    const byEnvironment = new Map<string, FlowDeploymentParticipationDraft[]>();
    const seen = new Set<string>();
    const addHop = (edge: LinkedEdge, environment: string | undefined, logicalEdgeId?: string): void => {
      const draft = {
        ...base,
        deploymentEdgeId: edge.id,
        ...(environment === undefined ? {} : { environment }),
        ...(logicalEdgeId === undefined ? {} : { logicalEdgeId }),
      };
      const key = deploymentParticipationKey(draft);
      if (!seen.has(key)) {
        seen.add(key);
        addToIndex(byEnvironment, environment ?? "", draft);
      }
    };
    const starts = new Map<string, string>();
    if (bound !== undefined) {
      for (const hop of bound.binding.hops) {
        addHop(hop.edge, hop.environment);
        if (interaction.traversalSource === bound.participantId) starts.set(hop.environment ?? "", hop.infrastructureId);
      }
    } else if (interaction.conformance === "matched") {
      for (const logicalEdgeId of interaction.matchedEdgeIds) {
        for (const hop of this.routesByLogicalEdge.get(logicalEdgeId) ?? []) {
          for (const environment of hop.environments) addHop(hop.edge, environment, logicalEdgeId);
        }
      }
    }
    const edge = (id: string) => this.result.edges[this.edgeOrder.get(id) ?? -1] ?? this.syntheticEdges.get(id);
    return [...byEnvironment].flatMap(([environment, values]) => orderDeploymentRoute(
      values.sort((a, b) => this.edgeOrder.get(a.deploymentEdgeId)! - this.edgeOrder.get(b.deploymentEdgeId)!
        || this.logicalOrder(a) - this.logicalOrder(b)),
      starts.get(environment) ?? interaction.traversalSource,
      edge,
      this.elementsById,
    ));
  }

  private logicalOrder(draft: FlowDeploymentParticipationDraft): number {
    return this.projectedById.get(draft.deploymentEdgeId)?.logicalEdgeIds.indexOf(draft.logicalEdgeId ?? "") ?? 0;
  }

  participationsOnDeploymentEdge(edgeId: string): readonly FlowDeploymentParticipation[] {
    return this.deploymentSteps(edgeId).flatMap((step) =>
      this.deploymentParticipations(step).filter(({ deploymentEdgeId }) => deploymentEdgeId === edgeId)
    ).sort((left, right) => compareBase(left, right)
      || (left.environment ?? "").localeCompare(right.environment ?? "")
      || (left.logicalEdgeId ?? "").localeCompare(right.logicalEdgeId ?? ""));
  }

  private endpointsForInfrastructure(id: string): readonly string[] {
    if (this.endpointInfrastructureIndex === undefined) {
      const endpoints = new Map<string, string[]>();
      for (const endpoint of this.stepsByEndpoint.keys()) {
        for (const id of new Set(this.endpointInfrastructure(endpoint).map(({ infrastructure }) => infrastructure.id))) {
          addToIndex(endpoints, id, endpoint);
        }
      }
      this.endpointInfrastructureIndex = endpoints;
    }
    return this.endpointInfrastructureIndex.get(id) ?? [];
  }

  private endpointInfrastructure(endpoint: string): ReturnType<typeof endpointInfrastructure> {
    let items = this.infrastructureByEndpoint.get(endpoint);
    if (items === undefined) {
      items = endpointInfrastructure(endpoint, this.elementsById);
      this.infrastructureByEndpoint.set(endpoint, items);
    }
    return items;
  }

  hasInfrastructureExposure(id: string): boolean {
    return this.bindingsByInfrastructure.has(id) || this.endpointsForInfrastructure(id).length > 0
      || (this.routesByInfrastructure.get(id)?.some((hop) => hop.logicalEdgeIds.some((wire) => this.stepsByLogicalEdge.has(wire))) ?? false);
  }

  infrastructureExposures(id: string): readonly FlowInfrastructureExposure[] {
    return [...this.infrastructureSteps(id)].flatMap((step) => this.exposures(step, id)).sort(compareExposure);
  }

  infrastructureRoutes(id: string): readonly FlowInfrastructureRoute[] {
    const routes = new Map<string, FlowInfrastructureRoute[]>();
    for (const step of this.infrastructureSteps(id, true)) {
      const routeId = this.routeId(step);
      if (routes.has(routeId)) continue;
      routes.set(routeId, this.exposures(step, id).map(({ kind, environment, evidencePath }) => ({
        routeId, kind, evidencePath, ...(environment === undefined ? {} : { environment }),
      })));
    }
    return [...routes.values()].flat();
  }

  private infrastructureSteps(id: string, compact = false): ReadonlySet<FlowStep> {
    const select = (steps: readonly FlowStep[]) => compact ? this.distinctRoutes(steps) : steps;
    return new Set([
      ...(this.bindingsByInfrastructure.get(id)?.flatMap(select) ?? []),
      ...this.endpointsForInfrastructure(id).flatMap((endpoint) => select(this.stepsByEndpoint.get(endpoint) ?? [])),
      ...(this.routesByInfrastructure.get(id)?.flatMap((hop) =>
        hop.logicalEdgeIds.flatMap((wire) => select(this.logicalSteps(wire)))) ?? []),
    ]);
  }

  private distinctRoutes(steps: readonly FlowStep[]): readonly FlowStep[] {
    let distinct = this.representativeLists.get(steps);
    if (distinct === undefined) {
      distinct = [...new Map(steps.map((step) => [this.routeId(step), step])).values()];
      this.representativeLists.set(steps, distinct);
    }
    return distinct;
  }

  private exposures(step: FlowStep, infrastructureFilter?: string): readonly FlowInfrastructureExposure[] {
    const { flow, interaction } = step;
    const base = { ...participation(flow, interaction), conformance: interaction.conformance };
    const entries = new Map<string, FlowInfrastructureExposure>();
    const add = (
      infrastructureId: string,
      kind: FlowInfrastructureExposure["kind"],
      evidencePath: readonly string[],
      environment: string | undefined,
      logicalEdgeId?: string,
      deploymentEdgeId?: string,
    ): void => {
      if (infrastructureFilter !== undefined && infrastructureFilter !== infrastructureId) return;
      const exposure = {
        ...base, infrastructureId, kind, evidencePath,
        ...(environment === undefined ? {} : { environment }),
        ...(logicalEdgeId === undefined ? {} : { logicalEdgeId }),
        ...(deploymentEdgeId === undefined ? {} : { deploymentEdgeId }),
      };
      entries.set(exposureKey(exposure), exposure);
    };

    const bound = this.boundSteps.get(interaction.id);
    if (bound !== undefined) {
      for (const hop of bound.binding.hops) add(hop.infrastructureId, "use", [bound.binding.ownerId, hop.infrastructureId],
        hop.environment, undefined, hop.edge.id);
    } else if (interaction.conformance !== "deployment") {
      for (const logicalEdgeId of interaction.matchedEdgeIds) {
        for (const { edge, infrastructure } of this.routesByLogicalEdge.get(logicalEdgeId) ?? []) {
          for (const { id } of infrastructure) add(id, "route", [edge.source, edge.target], this.environment(id),
            logicalEdgeId, edge.id);
        }
      }
      const logicalIds = interaction.matchedEdgeIds.length === 0 ? [undefined] : interaction.matchedEdgeIds;
      for (const endpoint of unique([interaction.logicalSource, interaction.logicalTarget])) {
        for (const { owner, infrastructure, kind } of this.endpointInfrastructure(endpoint)) {
          for (const logicalEdgeId of logicalIds) add(infrastructure.id, kind, unique([endpoint, owner.id, infrastructure.id]),
            this.environment(infrastructure.id), logicalEdgeId);
        }
      }
    }
    return [...entries.values()];
  }

  realizations(flowId: string): readonly FlowInteractionRealization[] {
    const flow = this.result.flows.find(({ id }) => id === flowId);
    if (flow === undefined) return [];
    return flow.interactions.flatMap((interaction): FlowInteractionRealization[] => {
      if (interaction.conformance === "local" || interaction.conformance === "unresolved") return [];
      const step = { flow, interaction };
      const physical = this.deploymentParticipations(step);
      const exposures = this.exposures(step);
      const environments = unique([...physical, ...exposures].flatMap(({ environment }) =>
        environment === undefined ? [] : [environment])).sort();
      const effectiveEnvironments = environments.length === 0 ? [undefined] : environments;
      return effectiveEnvironments.map((environment) => {
        const environmentPhysical = physical.filter((item) => item.environment === environment);
        const mapped = (interaction.conformance === "matched" || interaction.conformance === "deployment")
          && environmentPhysical.length > 0;
        const reason = realizationReason(interaction, mapped);
        return {
          ...participation(flow, interaction),
          conformance: interaction.conformance,
          ...(environment === undefined ? {} : { environment }),
          status: mapped ? "mapped" : "unmapped",
          ...(reason === undefined ? {} : { reason }),
          logicalEdgeIds: interaction.matchedEdgeIds,
          deploymentEdgeIds: unique(environmentPhysical.map(({ deploymentEdgeId }) => deploymentEdgeId)),
          infrastructureIds: unique(exposures.filter((item) => item.environment === environment)
            .map(({ infrastructureId }) => infrastructureId)).sort(),
        };
      });
    });
  }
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

function orderDeploymentRoute(
  remaining: FlowDeploymentParticipationDraft[],
  start: string,
  findEdge: (id: string) => LinkedEdge | undefined,
  elementsById: ReadonlyMap<string, LinkedElement>,
): FlowDeploymentParticipation[] {
  let current = physicalTraversalEndpoint(start, remaining.map(({ deploymentEdgeId }) => findEdge(deploymentEdgeId)!), elementsById);
  const results: FlowDeploymentParticipation[] = [];
  while (remaining.length > 0) {
    const connectedIndex = remaining.findIndex(({ deploymentEdgeId }) => {
      const edge = findEdge(deploymentEdgeId);
      return edge?.source === current || edge?.target === current;
    });
    const [selected] = remaining.splice(Math.max(connectedIndex, 0), 1);
    const edge = findEdge(selected!.deploymentEdgeId)!;
    const forward = connectedIndex < 0 || edge.source === current;
    results.push({
      ...selected!,
      physicalOrder: results.length + 1,
      physicalTraversalDirection: forward ? "forward" : "reverse",
      physicalContinuousFromPrevious: results.length > 0 && connectedIndex >= 0,
    });
    current = forward ? edge.target : edge.source;
  }
  return results;
}

function addToIndex<T>(index: Map<string, T[]>, key: string, value: T): void {
  const values = index.get(key);
  if (values === undefined) index.set(key, [value]);
  else values.push(value);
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

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}

function uniqueById(values: readonly LinkedElement[]): LinkedElement[] {
  return [...new Map(values.map((value) => [value.id, value])).values()];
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

function compareBase(left: FlowEdgeParticipation, right: FlowEdgeParticipation): number {
  return left.flowId.localeCompare(right.flowId)
    || left.ordinal - right.ordinal
    || left.interactionId.localeCompare(right.interactionId);
}

function compareExposure(left: FlowInfrastructureExposure, right: FlowInfrastructureExposure): number {
  return compareBase(left, right)
    || (left.environment ?? "").localeCompare(right.environment ?? "")
    || left.kind.localeCompare(right.kind)
    || (left.deploymentEdgeId ?? "").localeCompare(right.deploymentEdgeId ?? "");
}
