export const diagramWheelDecisionDelay = 40;
export const minimumDiagramScale = 0.25;
export const maximumDiagramScale = 3;

const pixelDeltaMode = 0;
const lineDeltaMode = 1;
const pageDeltaMode = 2;
const lineDeltaPixels = 40;
const pageDeltaPixels = 800;
const knownMouseWheelDelta = 4.000244140625;
const trackpadDeltaThreshold = 4;
const repeatedTrackpadThreshold = 200;
const zoomRate = 0.0045;
const maximumZoomDelta = 240;

export type DiagramWheelIntent = 'pan' | 'zoom';

export type DiagramWheelSample = {
  readonly rawDeltaX: number;
  readonly rawDeltaY: number;
  readonly deltaMode: number;
  readonly deltaX: number;
  readonly deltaY: number;
  readonly clientX: number;
  readonly clientY: number;
  readonly timeStamp: number;
  readonly modifierZoom: boolean;
};

export type DiagramWheelMotion = {
  readonly intent: DiagramWheelIntent;
  readonly deltaX: number;
  readonly deltaY: number;
  readonly clientX: number;
  readonly clientY: number;
};

export type DiagramWheelClassification = {
  readonly pending: boolean;
  readonly motion?: DiagramWheelMotion;
};

export type DiagramWheelClassifier = {
  feed(sample: DiagramWheelSample): DiagramWheelClassification;
  flush(): DiagramWheelMotion | undefined;
  reset(): void;
};

/**
 * Browsers expose mouse wheels and two-finger trackpad scrolling through the
 * same WheelEvent API. This classifier follows the proven Mapbox strategy:
 * use unambiguous delta shapes immediately and hold an ambiguous first event
 * briefly so its cadence can identify the device.
 */
export function createDiagramWheelClassifier(): DiagramWheelClassifier {
  let intent: DiagramWheelIntent | undefined;
  let pendingSample: DiagramWheelSample | undefined;

  return {
    feed(sample) {
      if (sample.modifierZoom && intent !== 'zoom') {
        intent = 'zoom';
        const samples = pendingSample === undefined ? [sample] : [pendingSample, sample];
        pendingSample = undefined;
        return { pending: false, motion: combineSamples(intent, samples) };
      }

      if (intent !== undefined) {
        return { pending: false, motion: combineSamples(intent, [sample]) };
      }

      const immediateIntent = classifyImmediate(sample);
      if (pendingSample === undefined && immediateIntent === undefined) {
        pendingSample = sample;
        return { pending: true };
      }

      if (pendingSample === undefined) {
        intent = immediateIntent ?? 'zoom';
        return { pending: false, motion: combineSamples(intent, [sample]) };
      }

      intent = immediateIntent ?? classifyRepeated(pendingSample, sample);
      const motion = combineSamples(intent, [pendingSample, sample]);
      pendingSample = undefined;
      return { pending: false, motion };
    },

    flush() {
      if (pendingSample === undefined) return undefined;
      intent = 'zoom';
      const motion = combineSamples(intent, [pendingSample]);
      pendingSample = undefined;
      return motion;
    },

    reset() {
      intent = undefined;
      pendingSample = undefined;
    }
  };
}

export function scaleFromWheel(
  currentScale: number,
  deltaY: number,
  minimum = minimumDiagramScale,
  maximum = maximumDiagramScale
): number {
  const normalizedScale = Number.isFinite(currentScale) ? currentScale : 1;
  if (!Number.isFinite(deltaY)) return clamp(normalizedScale, minimum, maximum);
  const boundedDelta = clamp(deltaY, -maximumZoomDelta, maximumZoomDelta);
  return clamp(normalizedScale * Math.exp(-boundedDelta * zoomRate), minimum, maximum);
}

function classifyImmediate(sample: DiagramWheelSample): DiagramWheelIntent | undefined {
  if (sample.modifierZoom) return 'zoom';
  if (sample.rawDeltaX !== 0 || sample.rawDeltaY === 0) return 'pan';
  if (sample.deltaMode === lineDeltaMode || sample.deltaMode === pageDeltaMode) return 'zoom';
  if (sample.deltaMode !== pixelDeltaMode) return undefined;

  const value = deviceDelta(sample);
  if (value !== 0 && value % knownMouseWheelDelta === 0) return 'zoom';
  if (value !== 0 && Math.abs(value) < trackpadDeltaThreshold) return 'pan';
  return undefined;
}

function classifyRepeated(previous: DiagramWheelSample, current: DiagramWheelSample): DiagramWheelIntent {
  const elapsed = Math.max(1, current.timeStamp - previous.timeStamp);
  return Math.abs(elapsed * deviceDelta(current)) < repeatedTrackpadThreshold ? 'pan' : 'zoom';
}

function deviceDelta(sample: DiagramWheelSample): number {
  if (sample.deltaMode === lineDeltaMode) return sample.rawDeltaY * lineDeltaPixels;
  if (sample.deltaMode === pageDeltaMode) return sample.rawDeltaY * pageDeltaPixels;
  return sample.rawDeltaY;
}

function combineSamples(intent: DiagramWheelIntent, samples: readonly DiagramWheelSample[]): DiagramWheelMotion {
  const latest = samples[samples.length - 1]!;
  return {
    intent,
    deltaX: samples.reduce((sum, sample) => sum + sample.deltaX, 0),
    deltaY: samples.reduce((sum, sample) => sum + sample.deltaY, 0),
    clientX: latest.clientX,
    clientY: latest.clientY
  };
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}
