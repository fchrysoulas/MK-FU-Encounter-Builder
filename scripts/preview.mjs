import { previewIsCurrent } from './foundry.mjs';

export class MapPreview {
  constructor(placement, plan, onMove, onInvalidated) {
    this.placement = placement;
    this.plan = plan;
    this.board = document.getElementById('board') ?? canvas.app?.view;
    if (!this.board) throw new Error('The map is not available for a placement preview.');
    this.element = document.createElement('div');
    this.element.className = 'mk-fu-preview';
    this.element.setAttribute('aria-hidden', 'true');
    if (placement.outline) {
      this.outline = document.createElement('div');
      this.outline.className = 'mk-fu-area-outline';
      this.element.append(this.outline);
    }
    this.markers = placement.markers.map((_spot, i) => {
      const marker = document.createElement('span');
      marker.textContent = String(i + 1);
      this.element.append(marker);
      return marker;
    });
    document.body.append(this.element);
    this.events = new AbortController();
    this.onMove = onMove;
    this.onInvalidated = onInvalidated;
    this.draw();
    this.panHook = Hooks.on('canvasPan', () => this.update());
    this.tearDownHook = Hooks.on('canvasTearDown', () => this.onInvalidated());
    window.addEventListener('resize', () => this.update(), { signal: this.events.signal });
  }

  update() {
    if (previewIsCurrent(this.placement, this.plan)) this.draw();
    else this.onInvalidated();
  }

  draw() {
    const board = this.board.getBoundingClientRect();
    Object.assign(this.element.style, {
      left: board.left + 'px', top: board.top + 'px', width: board.width + 'px', height: board.height + 'px',
    });
    const drawBox = (element, { x, y, width, height }) => {
      const start = canvas.clientCoordinatesFromCanvas({ x, y });
      const end = canvas.clientCoordinatesFromCanvas({ x: x + width, y: y + height });
      Object.assign(element.style, {
        left: start.x - board.left + 'px', top: start.y - board.top + 'px',
        width: end.x - start.x + 'px', height: end.y - start.y + 'px',
      });
    };
    if (this.outline) drawBox(this.outline, this.placement.outline);
    this.placement.markers.forEach((box, i) => drawBox(this.markers[i], box));
  }

  pickPoint() {
    this.pick(1, ([point]) => this.onMove(point));
  }

  pickArea(onArea, onFirst, onCancel) {
    this.pick(2, ([first, second]) => onArea(first, second), onFirst, onCancel);
  }

  pick(count, complete, onFirst, onCancel) {
    this.cancelPicking();
    this.picker = new AbortController();
    const points = [];
    this.element.classList.add('mk-picking');
    this.element.addEventListener('click', event => {
      points.push(canvas.canvasCoordinatesFromClient({ x: event.clientX, y: event.clientY }));
      if (points.length < count) {
        onFirst?.();
        return;
      }
      this.cancelPicking();
      complete(points);
    }, { signal: this.picker.signal });
    window.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      this.cancelPicking();
      onCancel?.();
    }, { capture: true, signal: this.picker.signal });
  }

  cancelPicking() {
    this.picker?.abort();
    this.element.classList.remove('mk-picking');
  }

  close() {
    this.cancelPicking();
    this.events.abort();
    Hooks.off('canvasPan', this.panHook);
    Hooks.off('canvasTearDown', this.tearDownHook);
    this.element.remove();
  }
}
