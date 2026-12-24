export interface FlowPlaybackState {
  readonly flowId?: string;
  readonly status: 'idle' | 'playing' | 'paused';
  readonly revision: number;
}

export type FlowPlaybackEvent =
  | { readonly type: 'select'; readonly flowId?: string }
  | { readonly type: 'status'; readonly status: 'playing' | 'paused' }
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
  return { ...state, status: event.status };
}
