const OWNER = "[data-poster-id]";

const focusKey = el => [
  el.tagName, el.name ?? "", JSON.stringify({ ...el.dataset }), JSON.stringify({ ...el.parentElement?.closest(OWNER)?.dataset })
].join("|");

export function markFocus(root) {
  const el = document.activeElement;
  return root && el && el !== root && root.contains(el) ? { tag: el.tagName, key: focusKey(el) } : null;
}

export function restoreFocus(root, mark) {
  if ( !mark || root.contains(document.activeElement) ) return;
  [...root.querySelectorAll(mark.tag)].find(el => focusKey(el) === mark.key)?.focus({ preventScroll: true });
}

let pressing = false;
const waiting = new Set();

window.addEventListener("mousedown", event => {
  pressing = !!event.target?.closest?.("button");
}, true);
window.addEventListener("mouseup", () => {
  if ( !pressing ) return;
  setTimeout(() => {
    pressing = false;
    const list = [...waiting];
    waiting.clear();
    for ( const fn of list ) fn();
  }, 0);
}, true);

export function whenReleased(fn) {
  if ( pressing ) waiting.add(fn);
  else fn();
}
