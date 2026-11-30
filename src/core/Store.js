import { EventDispatcher } from './EventDispatcher.js';
import { applyOp } from './ops.js';

/**
 * Holds one document (a map, an org, a strategy) and is the only thing
 * that changes it. Pass a different `applyOp` to use another op vocabulary
 * (see core/collections.js); the ecosystem map's ops are the default.
 *
 *   store.apply(ops.moveActor(id, x, y));
 *   store.addEventListener('change', e => e.op);
 *
 * apply(op, { history: false }) changes the map without an undo entry,
 * which tools use for live previews while dragging. The final op of a drag
 * passes { inverse } so undo returns to where the drag started.
 */
export class Store extends EventDispatcher {
  constructor(map, apply = applyOp) {
    super();
    this.map = map;
    this.applyOp = apply;
    this.undoStack = [];
    this.redoStack = [];
  }

  /**
   * `preview` on the change event marks an op without history (a drag in
   * progress); `remote` marks one that came from someone else (facilitation
   * mode), so it isn't sent back.
   */
  apply(op, { history = true, inverse, remote = false } = {}) {
    const inv = this.applyOp(this.map, op);
    if (history) {
      this.undoStack.push(inverse ?? inv);
      this.redoStack.length = 0;
    }
    this.dispatchEvent({ type: 'change', op, preview: !history && !remote, remote });
    return op;
  }

  // With others editing too, an undo can point at something they've since deleted: drop that step.
  undo() {
    const op = this.undoStack.pop();
    if (!op) return;
    try { this.redoStack.push(this.applyOp(this.map, op)); } catch { return; }
    this.dispatchEvent({ type: 'change', op });
  }

  redo() {
    const op = this.redoStack.pop();
    if (!op) return;
    try { this.undoStack.push(this.applyOp(this.map, op)); } catch { return; }
    this.dispatchEvent({ type: 'change', op });
  }

  /** The document, by its general name. */
  get doc() {
    return this.map;
  }

  /** Replace the whole map (open, import, new). Clears history. */
  load(map) {
    this.map = map;
    this.undoStack = [];
    this.redoStack = [];
    this.dispatchEvent({ type: 'change', op: { op: 'load' } });
  }
}
