import { isPlacementContextCurrent } from './foundry.mjs';

export class MonsterAreaView {
  constructor(placement, onInvalidated) {
    this.placement = placement;
    this.board = document.getElementById('board') ?? canvas.app?.view;
    if (!this.board) throw new Error('The map is not available to mark a monster area.');
    this.element = document.createElement('div');
    this.element.className = 'mk-fu-area-view';
    this.element.setAttribute('aria-hidden', 'true');
    if (placement.outline) {
      this.outline = document.createElement('div');
      this.outline.className = 'mk-fu-area-outline';
      this.element.append(this.outline);
    }
    document.body.append(this.element);
    this.events = new AbortController();
    this.onInvalidated = onInvalidated;
    this.draw();
    this.panHook = Hooks.on('canvasPan', () => this.update());
    this.tearDownHook = Hooks.on('canvasTearDown', () => this.onInvalidated());
    window.addEventListener('resize', () => this.update(), { signal: this.events.signal });
  }

  update() {
    if (isPlacementContextCurrent(this.placement)) this.draw();
    else this.onInvalidated();
  }

  draw() {
    const board = this.board.getBoundingClientRect();
    Object.assign(this.element.style, {
      left: board.left + 'px', top: board.top + 'px', width: board.width + 'px', height: board.height + 'px',
    });
    if (!this.outline) return;
    const { x, y, width, height } = this.placement.outline;
    const start = canvas.clientCoordinatesFromCanvas({ x, y });
    const end = canvas.clientCoordinatesFromCanvas({ x: x + width, y: y + height });
    Object.assign(this.outline.style, {
      left: start.x - board.left + 'px', top: start.y - board.top + 'px',
      width: end.x - start.x + 'px', height: end.y - start.y + 'px',
    });
  }

  pickArea(onArea, onFirst, onCancel) {
    this.cancelPicking();
    this.picker = new AbortController();
    let first;
    this.element.classList.add('mk-picking');
    this.element.addEventListener('click', event => {
      const point = canvas.canvasCoordinatesFromClient({ x: event.clientX, y: event.clientY });
      if (!first) {
        first = point;
        onFirst?.();
        return;
      }
      this.cancelPicking();
      onArea(first, point);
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
