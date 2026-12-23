// What is folded open on the pages, and the small rules for what starts open. It lasts for the session (the pages repaint
// every few minutes, so it has to survive that); only the "sun, air & wind" choice is kept in localStorage.
import { getRaw, setRaw } from './store.js';

export const TODO_AUTO_OPEN = 3;
export const FINE_KEY = 'hl.ui.fine';

/** key -> open, only for things the user tapped. */
export const ui = { open: new Map() };
export const isOpen = (key, byDefault = false) => (ui.open.has(key) ? ui.open.get(key) : !!byDefault);

/** Should the plan's to-do list start open? Few items, before the first stop, or looking ahead (soon / tomorrow). */
export function todoDefaultOpen({ count, status, mode }) {
  return count <= TODO_AUTO_OPEN || status === 'before' || mode === 'soon' || mode === 'tomorrow';
}

let fineMem = null; // in case storage is blocked: the choice still holds for the session
export function fineOpen() { return fineMem != null ? fineMem : getRaw(FINE_KEY) === '1'; }
export function setFineOpen(on) { fineMem = !!on; setRaw(FINE_KEY, on ? '1' : '0'); }
