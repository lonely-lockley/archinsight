import {
  createDiagramWheelClassifier,
  maximumDiagramScale,
  minimumDiagramScale,
  scaleFromWheel,
  type DiagramWheelSample
} from '@archinsight/workbench/diagram-viewport-gestures';
import { describe, expect, it } from 'vitest';

const sample = (overrides: Partial<DiagramWheelSample> = {}): DiagramWheelSample => ({
  rawDeltaX: 0,
  rawDeltaY: 10,
  deltaMode: 0,
  deltaX: 0,
  deltaY: 10,
  clientX: 120,
  clientY: 80,
  timeStamp: 100,
  modifierZoom: false,
  ...overrides
});

describe('diagram viewport wheel gestures', () => {
  it('routes line-based mouse wheel input to zoom immediately', () => {
    const classifier = createDiagramWheelClassifier();
    const result = classifier.feed(sample({ rawDeltaY: 3, deltaY: 54, deltaMode: 1 }));

    expect(result).toEqual({
      pending: false,
      motion: { intent: 'zoom', deltaX: 0, deltaY: 54, clientX: 120, clientY: 80 }
    });
  });

  it('routes small and two-axis trackpad input to pan', () => {
    const small = createDiagramWheelClassifier().feed(sample({ rawDeltaY: 2, deltaY: 2 }));
    const diagonal = createDiagramWheelClassifier().feed(sample({
      rawDeltaX: 8, rawDeltaY: 12, deltaX: 8, deltaY: 12
    }));

    expect(small.motion?.intent).toBe('pan');
    expect(diagonal.motion).toMatchObject({ intent: 'pan', deltaX: 8, deltaY: 12 });
  });

  it('uses event cadence to resolve ambiguous trackpad and wheel bursts', () => {
    const trackpad = createDiagramWheelClassifier();
    expect(trackpad.feed(sample()).pending).toBe(true);
    expect(trackpad.feed(sample({ timeStamp: 110 })).motion).toMatchObject({
      intent: 'pan', deltaY: 20
    });

    const wheel = createDiagramWheelClassifier();
    expect(wheel.feed(sample({ rawDeltaY: 100, deltaY: 100 })).pending).toBe(true);
    expect(wheel.feed(sample({ rawDeltaY: 100, deltaY: 100, timeStamp: 110 })).motion).toMatchObject({
      intent: 'zoom', deltaY: 200
    });
  });

  it('treats a singular ambiguous event as a mouse wheel after the decision delay', () => {
    const classifier = createDiagramWheelClassifier();
    expect(classifier.feed(sample({ rawDeltaY: 100, deltaY: 100 })).pending).toBe(true);
    expect(classifier.flush()).toMatchObject({ intent: 'zoom', deltaY: 100 });
    expect(classifier.flush()).toBeUndefined();
  });

  it('locks the selected intent for a gesture and lets pinch zoom override pan', () => {
    const classifier = createDiagramWheelClassifier();
    expect(classifier.feed(sample({ rawDeltaY: 2, deltaY: 2 })).motion?.intent).toBe('pan');
    expect(classifier.feed(sample({ rawDeltaY: 100, deltaY: 100 })).motion?.intent).toBe('pan');
    expect(classifier.feed(sample({ rawDeltaY: 1, deltaY: 1, modifierZoom: true })).motion?.intent).toBe('zoom');
    expect(classifier.feed(sample({ rawDeltaY: 1, deltaY: 1 })).motion?.intent).toBe('zoom');
  });

  it('zooms proportionally in the expected direction and respects scale limits', () => {
    expect(scaleFromWheel(1, -100)).toBeCloseTo(Math.exp(0.45));
    expect(scaleFromWheel(1, 100)).toBeCloseTo(Math.exp(-0.45));
    expect(scaleFromWheel(maximumDiagramScale, -1000)).toBe(maximumDiagramScale);
    expect(scaleFromWheel(minimumDiagramScale, 1000)).toBe(minimumDiagramScale);
    expect(scaleFromWheel(Number.NaN, Number.NaN)).toBe(1);
  });
});
