// A rich-text box for the settings panel (docs/MDX.md "Rich text in a setting"): a small copy of the editor, with bold,
// italic, a link and the two kinds of list, for a setting whose value is Markdown (a FAQ answer, a note, a card text).
// What the writer types is written back as Markdown, and a block they did not touch is kept as it was. A value that uses
// something the small editor cannot draw (a table, a picture, raw HTML) is shown as its Markdown, in a text box, so
// nothing is lost or rewritten.
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Link from '@tiptap/extension-link';
import { Placeholder } from '@tiptap/extensions';
import { ic } from './icons';
import { richDoc, richMarkdown } from './mdx/rich';
import { KeptAttrs } from './kept-attrs';
import { safeHref } from './link-rel';
import './styles/rich.css';

export interface RichField {
  el: HTMLElement;
  sync: () => void;
}

const live = new Set<{ el: HTMLElement; editor: Editor }>();
/** Destroys the small editors whose box has left the page (a panel drawn again, a row deleted). */
export function sweepRich(): void {
  for (const r of live) {
    if (r.el.isConnected) continue;
    r.editor.destroy();
    live.delete(r);
  }
}


const tool = (label: string, icon: string, run: () => void): HTMLButtonElement => {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'ms-iconbtn ms-rich__tool';
  b.innerHTML = ic(icon, 14);
  b.setAttribute('aria-label', label);
  b.title = label;
  b.addEventListener('mousedown', (e) => e.preventDefault());
  b.addEventListener('click', run);
  return b;
};

/**
 * The box. `get` is the setting's Markdown now, `set` takes the next. `fallback` draws the plain Markdown box (the panel's
 * own text input) for a value the small editor cannot draw.
 */
export function richField(label: string, get: () => string, set: (v: string) => void, fallback: (label: string, get: () => string, set: (v: string) => void) => RichField): RichField {
  // later, not now: a row's boxes are made before the row is put on the page, so none of them is on it yet
  queueMicrotask(sweepRich);
  const doc = richDoc(get());
  if (!doc) {
    const f = fallback(label, get, set);
    const hint = document.createElement('span');
    hint.className = 'ms-field__hint';
    hint.textContent = 'This text has formatting the small editor cannot show, so it is shown as Markdown.';
    f.el.append(hint);
    return f;
  }

  const wrap = document.createElement('div');
  wrap.className = 'ms-field ms-rich';
  const name = document.createElement('span');
  name.className = 'ms-field__label';
  name.textContent = label;
  const box = document.createElement('div');
  box.className = 'ms-rich__box';
  const bar = document.createElement('div');
  bar.className = 'ms-rich__bar';
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', `Formatting for ${label}`);
  const host = document.createElement('div');
  host.className = 'ms-rich__host';
  const linkRow = document.createElement('div');
  linkRow.className = 'ms-rich__link';
  linkRow.hidden = true;
  const linkInput = document.createElement('input');
  linkInput.type = 'text';
  linkInput.className = 'ms-input';
  linkInput.placeholder = 'Paste a link, or type a page address';
  linkInput.setAttribute('aria-label', `Link for ${label}`);
  linkRow.append(linkInput);
  box.append(bar, linkRow, host);
  wrap.append(name, box);

  let last = get();
  let ready = false;
  const editor = new Editor({
    element: host,
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3, 4, 5, 6] }, underline: false, link: false }),
      Link.extend({ priority: 50 }).configure({ openOnClick: false, autolink: false, linkOnPaste: true, isAllowedUri: (u) => safeHref(u), HTMLAttributes: { target: null, rel: null, class: null } }),
      KeptAttrs,
      Placeholder.configure({ placeholder: 'Write…' }),
    ],
    content: doc,
    editorProps: { attributes: { class: 'ms-rich__text', role: 'textbox', 'aria-multiline': 'true', 'aria-label': label, spellcheck: 'true' } },
    onUpdate: ({ editor: e }) => {
      const next = richMarkdown(e.getJSON() as never, last);
      if (next === last) return;
      last = next;
      set(next);
    },
    onSelectionUpdate: () => marks(),
    onTransaction: () => marks(),
  });
  live.add({ el: wrap, editor });

  const buttons = {
    bold: tool('Bold', 'bold', () => editor.chain().focus().toggleBold().run()),
    italic: tool('Italic', 'italic', () => editor.chain().focus().toggleItalic().run()),
    link: tool('Link', 'link', () => openLink()),
    bulletList: tool('Bulleted list', 'list', () => editor.chain().focus().toggleBulletList().run()),
    orderedList: tool('Numbered list', 'ordered', () => editor.chain().focus().toggleOrderedList().run()),
  };
  bar.append(...Object.values(buttons));
  function marks(): void {
    if (!ready) return;
    for (const [type, b] of Object.entries(buttons)) {
      const on = editor.isActive(type);
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', String(on));
    }
  }
  ready = true;
  marks();

  function openLink(): void {
    linkRow.hidden = false;
    linkInput.value = (editor.getAttributes('link').href as string | undefined) ?? '';
    linkInput.focus();
    linkInput.select();
  }
  function closeLink(): void {
    linkRow.hidden = true;
    editor.commands.focus();
  }
  linkInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeLink();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const href = linkInput.value.trim();
      const chain = editor.chain().focus().extendMarkRange('link');
      if (!href) chain.unsetLink().run();
      else if (safeHref(href)) chain.setLink({ href }).run();
      closeLink();
    }
  });
  host.addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      openLink();
    }
  });

  return {
    el: wrap,
    sync: () => {
      // the value changed somewhere else (an undo on the canvas): follow it, unless the writer is typing here
      const now = get();
      if (now === last || editor.isFocused || !linkRow.hidden) return;
      const next = richDoc(now);
      if (!next) return;
      last = now;
      editor.commands.setContent(next as never, { emitUpdate: false });
    },
  };
}
