import type {
  FlowInfrastructureExposureKind,
  LinkProjectResult,
} from './contracts.js';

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
  const flows = new Map(result.flows.map((flow) => [flow.id, flow]));
  return Object.fromEntries(Object.entries(result.flowExposuresByInfrastructure).map(([infrastructureId, exposures]) => {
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
    const impacts = [...groups.entries()].map(([key, group]): FlowInfrastructureImpact => {
      const [flowId = '', environment = ''] = key.split('\0');
      const flow = flows.get(flowId);
      return {
        infrastructureId,
        flowId,
        title: flow?.attributes.name?.[0] ?? flowId,
        sourceIdentity: flow?.sourceIdentity ?? '',
        ...(environment.length === 0 ? {} : { environment }),
        ordinals: [...group.ordinals].sort((left, right) => left - right),
        kinds: [...group.kinds].sort(),
        evidencePaths: [...group.evidencePaths.values()].sort((left, right) => left.join('/').localeCompare(right.join('/'))),
      };
    }).sort((left, right) => left.flowId.localeCompare(right.flowId) || (left.environment ?? '').localeCompare(right.environment ?? ''));
    return [infrastructureId, impacts];
  }));
}
