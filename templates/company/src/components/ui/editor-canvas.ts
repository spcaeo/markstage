// Is this page being shown inside the Markstage editor (its canvas) and not to a visitor? Two signals, either is enough:
// - the page sits in a frame (`window.top !== window`): the editor draws the page in an iframe, and a pop-up has no place
//   in any frame;
// - the page carries the editor's field markers (`data-ms-field`, `data-ms-section`): a build made for editing writes
//   them next to every editable value, a published build never does.
// The exit popup, the region banner and the sticky bar return at once when this is true, so they neither cover the
// canvas nor use up the visitor's once-a-day popup (which is kept in the browser's storage).
export function inEditorCanvas(): boolean {
  try {
    if (window.top !== window) return true;
  } catch {
    // reading a parent of another origin can throw: the page is framed
    return true;
  }
  return document.querySelector('[data-ms-field], [data-ms-section]') !== null;
}
