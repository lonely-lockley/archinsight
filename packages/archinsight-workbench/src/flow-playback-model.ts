export interface FlowPlaybackState {
  readonly flowId?: string;
  readonly status: 'idle' | 'playing' | 'paused';
  readonly focusedPlaybackOrder?: number;
  readonly revision: number;
}

export type FlowPlaybackEvent =
  | { readonly type: 'select'; readonly flowId?: string }
  | { readonly type: 'toggle' }
  | { readonly type: 'previous' | 'next'; readonly playbackOrders: readonly number[] }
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
      ? { ...state, status: 'paused', focusedPlaybackOrder: state.focusedPlaybackOrder }
      : { flowId: state.flowId, status: 'playing', revision: state.revision + 1 };
  }
  if (event.type === 'restart') {
    return { flowId: state.flowId, status: 'playing', revision: state.revision + 1 };
  }
  const playbackOrders = [...new Set(event.playbackOrders)].sort((left, right) => left - right);
  if (playbackOrders.length === 0) return { ...state, status: 'paused' };
  const currentIndex = Math.max(0, playbackOrders.indexOf(state.focusedPlaybackOrder ?? playbackOrders[0]!));
  const offset = event.type === 'previous' ? -1 : 1;
  const focusedPlaybackOrder = playbackOrders[(currentIndex + offset + playbackOrders.length) % playbackOrders.length]!;
  return { ...state, status: 'paused', focusedPlaybackOrder };
}
