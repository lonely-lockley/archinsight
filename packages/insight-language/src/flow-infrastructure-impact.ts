import type {
  FlowInfrastructureExposure,
  FlowInfrastructureExposureKind,
  FlowInfrastructureRoute,
  LinkProjectResult,
} from './contracts.js';
import { flowIndex } from './flow-deployment-index.js';
import { parseFlowImpactClassToken, sequenceStepsForRoute } from './flow-render-identity.js';
import type { FlowSequenceDiagram } from './flow-sequence.js';

export interface FlowInfrastructureImpact {
  readonly infrastructureId: string;
  readonly flowId: string;
  readonly title: string;
  readonly sourceIdentity: string;
  readonly environment?: string;
  readonly ordinals: readonly number[];
  readonly kinds: readonly FlowInfrastructureExposureKind[];
  readonly evidencePaths: readonly (readonly string[])[];
}

export type FlowInfrastructureImpactMetadata = Readonly<Record<string, readonly FlowInfrastructureImpact[]>>;

export function flowInfrastructureImpactMetadata(result: LinkProjectResult): FlowInfrastructureImpactMetadata {
  const index = flowIndex(result);
  return Object.fromEntries(result.elements.filter(({ id }) => index.hasInfrastructureExposure(id))
    .map(({ id }) => [id, flowInfrastructureImpacts(result, id)]));
}

export function flowInfrastructureImpacts(
  result: LinkProjectResult,
  infrastructureId: string,
): readonly FlowInfrastructureImpact[] {
  const exposures = flowIndex(result).infrastructureExposures(infrastructureId);
  const flows = new Map(result.flows.map((flow) => [flow.id, {
    title: flow.attributes.name?.[0] ?? flow.id, sourceIdentity: flow.sourceIdentity,
  }]));
  return summarize(infrastructureId, exposures, flows);
}

type Exposure = Pick<FlowInfrastructureExposure, "flowId" | "ordinal" | "environment" | "evidencePath" | "kind">;
type FlowLabel = Pick<FlowSequenceDiagram, "title" | "sourceIdentity">;

export function flowInfrastructureImpactsFromClasses(
  infrastructureId: string,
  classes: Iterable<string>,
  flows: readonly FlowSequenceDiagram[],
): readonly FlowInfrastructureImpact[] {
  const routes = new Map<string, FlowInfrastructureRoute[]>();
  for (const token of classes) {
    const route = parseFlowImpactClassToken(token);
    if (route === undefined) continue;
    const matches = routes.get(route.routeId) ?? [];
    matches.push(route);
    routes.set(route.routeId, matches);
  }
  if (routes.size === 0) return [];
  function* exposures(): Iterable<Exposure> {
    for (const [routeId, matches] of routes) {
      for (const { flow, step } of sequenceStepsForRoute(flows, routeId)) {
        for (const route of matches) yield { flowId: flow.id, ordinal: step.ordinal, ...route };
      }
    }
  }
  return summarize(infrastructureId, exposures(), new Map(flows.map((flow) => [flow.id, flow])));
}

function summarize(
  infrastructureId: string,
  exposures: Iterable<Exposure>,
  flows: ReadonlyMap<string, FlowLabel>,
): readonly FlowInfrastructureImpact[] {
  const groups = new Map<string, {
    ordinals: Set<number>;
    kinds: Set<FlowInfrastructureExposureKind>;
    evidencePaths: Map<string, readonly string[]>;
  }>();
  for (const exposure of exposures) {
    const key = `${exposure.flowId}\0${exposure.environment ?? ''}`;
    const group = groups.get(key) ?? { ordinals: new Set(), kinds: new Set(), evidencePaths: new Map() };
    group.ordinals.add(exposure.ordinal);
    group.kinds.add(exposure.kind);
    group.evidencePaths.set(exposure.evidencePath.join('\0'), exposure.evidencePath);
    groups.set(key, group);
  }
  return [...groups.entries()].map(([key, group]): FlowInfrastructureImpact => {
    const [flowId = '', environment = ''] = key.split('\0');
    const flow = flows.get(flowId);
    return {
      infrastructureId,
      flowId,
      title: flow?.title ?? flowId,
      sourceIdentity: flow?.sourceIdentity ?? '',
      ...(environment.length === 0 ? {} : { environment }),
      ordinals: [...group.ordinals].sort((left, right) => left - right),
      kinds: [...group.kinds].sort(),
      evidencePaths: [...group.evidencePaths.values()].sort((left, right) => left.join('/').localeCompare(right.join('/'))),
    };
  }).sort((left, right) => left.flowId.localeCompare(right.flowId) || (left.environment ?? '').localeCompare(right.environment ?? ''));
}
