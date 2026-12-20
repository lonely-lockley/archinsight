export interface FlowPlaybackState {
  readonly flowId?: string;
  readonly status: 'idle' | 'playing' | 'paused';
  readonly focusedOrdinal?: number;
  readonly revision: number;
}

export type FlowPlaybackEvent =
  | { readonly type: 'select'; readonly flowId?: string }
  | { readonly type: 'toggle' }
  | { readonly type: 'previous' | 'next'; readonly ordinals: readonly number[] }
  | { readonly type: 'restart' }
  | { readonly type: 'close' };

export const idleFlowPlayback: FlowPlaybackState = { status: 'idle', revision: 0 };

export function updateFlowPlayback(state: FlowPlaybackState, event: FlowPlaybackEvent): FlowPlaybackState {
  if (event.type === 'select') {
    return event.flowId === undefined
      ? { status: 'idle', revision: state.revision + 1 }
      : { flowId: event.flowId, status: 'playing', revision: state.revision + 1 };
  }
  if (event.type === 'close') return { status: 'idle', revision: state.revision + 1 };
  if (state.flowId === undefined) return state;
  if (event.type === 'toggle') {
    return state.status === 'playing'
      ? { ...state, status: 'paused', focusedOrdinal: state.focusedOrdinal }
      : { flowId: state.flowId, status: 'playing', revision: state.revision + 1 };
  }
  if (event.type === 'restart') {
    return { flowId: state.flowId, status: 'playing', revision: state.revision + 1 };
  }
  const ordinals = [...new Set(event.ordinals)].sort((left, right) => left - right);
  if (ordinals.length === 0) return { ...state, status: 'paused' };
  const currentIndex = Math.max(0, ordinals.indexOf(state.focusedOrdinal ?? ordinals[0]!));
  const offset = event.type === 'previous' ? -1 : 1;
  const focusedOrdinal = ordinals[(currentIndex + offset + ordinals.length) % ordinals.length]!;
  return { ...state, status: 'paused', focusedOrdinal };
}
