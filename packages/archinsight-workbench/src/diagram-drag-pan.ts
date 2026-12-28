export function dragDiagramViewport(surface: HTMLElement, viewport: HTMLElement | undefined) {
  let release = viewport === undefined ? undefined : enableDragPan(surface, viewport);

  return {
    update(next: HTMLElement | undefined) {
      if (next === viewport) return;
      release?.();
      viewport = next;
      release = next === undefined ? undefined : enableDragPan(surface, next);
    },
    destroy() {
      release?.();
    }
  };
}

function enableDragPan(surface: HTMLElement, viewport: HTMLElement): () => void {
  const listeners = new AbortController();
  const { signal } = listeners;
  let pointer: { id: number; x: number; y: number; dragging: boolean } | undefined;
  let suppressClick = false;

  function reset(): void {
    const pointerId = pointer?.id;
    pointer = undefined;
    surface.classList.remove('diagram-dragging');
    if (pointerId !== undefined && surface.hasPointerCapture(pointerId)) surface.releasePointerCapture(pointerId);
  }

  surface.addEventListener('pointerdown', (event) => {
    suppressClick = false;
    if (event.pointerType !== 'mouse' || event.button !== 0) return;
    if (viewport.scrollWidth <= viewport.clientWidth && viewport.scrollHeight <= viewport.clientHeight) return;
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, dragging: false };
  }, { capture: true, signal });

  surface.addEventListener('pointermove', (event) => {
    if (pointer?.id !== event.pointerId) return;
    if ((event.buttons & 1) === 0) {
      reset();
      return;
    }
    const deltaX = event.clientX - pointer.x;
    const deltaY = event.clientY - pointer.y;
    if (!pointer.dragging) {
      if (Math.hypot(deltaX, deltaY) < 4) return;
      surface.setPointerCapture(event.pointerId);
      surface.classList.add('diagram-dragging');
      pointer.dragging = true;
      suppressClick = true;
    }
    viewport.scrollLeft -= deltaX;
    viewport.scrollTop -= deltaY;
    pointer.x = event.clientX;
    pointer.y = event.clientY;
  }, { signal });

  const finish = (event: PointerEvent): void => {
    if (pointer?.id === event.pointerId) reset();
  };
  surface.addEventListener('pointerup', finish, { signal });
  surface.addEventListener('pointercancel', finish, { signal });
  surface.addEventListener('lostpointercapture', finish, { signal });
  surface.addEventListener('pointerleave', (event) => {
    if (!pointer?.dragging) finish(event);
  }, { signal });
  surface.addEventListener('dragstart', (event) => {
    if (pointer !== undefined) event.preventDefault();
  }, { signal });
  surface.addEventListener('click', (event) => {
    if (!suppressClick || event.detail === 0) return;
    suppressClick = false;
    event.preventDefault();
    event.stopPropagation();
  }, { capture: true, signal });

  return () => {
    listeners.abort();
    reset();
  };
}
