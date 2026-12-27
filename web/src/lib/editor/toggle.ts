/**
 * A collapsible toggle block for the notes editor - the Notion one.
 *
 * Asked for on 2026-09-21, while interview research was being written into a
 * job note:
 *
 *   "Can you add new option to the note as toggle (like notion also have that)
 *    ... so I can expand and close when ever I needed some topics"
 *
 * A research note that
 * carries the company, the person, the salary benchmarks, the gaps and the
 * questions is long, and they want to open the section they need rather than
 * scroll past the four they do not. The OutlineRail helps them jump; this lets
 * them CLOSE what they are not reading, which is the other half of the problem.
 *
 * ## The shape
 *
 *   toggle            the container, carrying the open/closed state
 *     toggleSummary   the title line, always visible, inline content only
 *     toggleBody      everything underneath, hidden when closed
 *
 * Three nodes rather than one because the summary and the body need different
 * content rules - a title is a single line, a body is any blocks at all,
 * including another toggle.
 *
 * ## Why a node view rather than native <details>
 *
 * A native <summary> inside a contenteditable region toggles on every click, so
 * putting the caret in the middle of a title to fix a typo collapses the block
 * under you. The node view instead renders a chevron button that is explicitly
 * NOT editable, and leaves clicks on the text alone. Open state lives in an
 * attribute, so it round-trips through `getJSON()` and is still there after a
 * save and a reload.
 *
 * ## Persistence
 *
 * `open` is a real attribute on the node, so it is stored in `notesJson` with
 * everything else. Closing a section is a document edit and autosaves like any
 * other - which is what they asked for: closed stays closed until they open it.
 */
import { Node, mergeAttributes } from "@tiptap/core";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    toggleBlock: {
      /** Wrap the selection in a new collapsible toggle, or insert an empty one. */
      setToggle: () => ReturnType;
      /** Open or close the toggle the caret is currently inside. */
      toggleToggleOpen: () => ReturnType;
    };
  }
}

/** The title line. One line, inline content, never empty in practice. */
export const ToggleSummary = Node.create({
  name: "toggleSummary",
  content: "inline*",
  defining: true,
  selectable: false,

  parseHTML() {
    return [{ tag: "summary" }, { tag: 'div[data-toggle-summary]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["summary", mergeAttributes(HTMLAttributes, { "data-toggle-summary": "" }), 0];
  },
});

/** Everything under the title. Any blocks, including nested toggles. */
export const ToggleBody = Node.create({
  name: "toggleBody",
  content: "block+",
  defining: true,
  selectable: false,

  parseHTML() {
    return [{ tag: "div[data-toggle-body]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-toggle-body": "" }), 0];
  },
});

export const Toggle = Node.create({
  name: "toggle",
  group: "block",
  content: "toggleSummary toggleBody",
  defining: true,

  addAttributes() {
    return {
      open: {
        default: true,
        parseHTML: (element) => element.getAttribute("data-open") !== "false",
        renderHTML: (attributes) => ({ "data-open": attributes.open ? "true" : "false" }),
      },
    };
  },

  parseHTML() {
    return [{ tag: "details" }, { tag: "div[data-toggle]" }];
  },

  renderHTML({ HTMLAttributes }) {
    // Serialised as a real <details>, so anything that reads the HTML rather
    // than the JSON - a copy-paste into another editor, a future export - gets
    // a block that still collapses without any of our CSS.
    return ["details", mergeAttributes(HTMLAttributes, { "data-toggle": "" }), 0];
  },

  addCommands() {
    return {
      setToggle:
        () =>
        ({ chain, state }) => {
          const { from, to, empty } = state.selection;
          // Wrapping a selection keeps what they had already written as the body,
          // which is what "make this a toggle" should mean. An empty selection
          // gets a blank one to type into.
          const body = empty
            ? [{ type: "paragraph" }]
            : [{ type: "paragraph", content: [{ type: "text", text: state.doc.textBetween(from, to, "\n") }] }];

          return chain()
            .focus()
            .insertContent({
              type: this.name,
              attrs: { open: true },
              content: [
                { type: "toggleSummary" },
                { type: "toggleBody", content: body },
              ],
            })
            .run();
        },

      toggleToggleOpen:
        () =>
        ({ state, dispatch }) => {
          // Walk out from the caret to the nearest enclosing toggle. $from.depth
          // counts ancestors, so this handles a toggle nested inside another.
          const { $from } = state.selection;
          for (let d = $from.depth; d > 0; d--) {
            const node = $from.node(d);
            if (node.type.name === this.name) {
              if (dispatch) {
                const pos = $from.before(d);
                dispatch(state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, open: !node.attrs.open }));
              }
              return true;
            }
          }
          return false;
        },
    };
  },

  addKeyboardShortcuts() {
    return {
      // Enter at the end of the title moves into the body rather than trying to
      // split the summary, which the schema forbids anyway. Without this the
      // key appears to do nothing, which reads as a broken editor.
      Enter: ({ editor }) => {
        const { $from, empty } = editor.state.selection;
        if (!empty) return false;
        if ($from.parent.type.name !== "toggleSummary") return false;
        if ($from.parentOffset !== $from.parent.content.size) return false;

        // The first position inside the body sits two nodes on from the end of
        // the summary: out of the summary, into the body, into its paragraph.
        const target = $from.after($from.depth) + 2;
        return editor.commands.setTextSelection(target);
      },
    };
  },

  addNodeView() {
    return ({ node, editor, getPos }) => {
      const dom = document.createElement("div");
      dom.className = "nx-toggle";
      dom.setAttribute("data-open", node.attrs.open ? "true" : "false");

      const chevron = document.createElement("button");
      chevron.type = "button";
      chevron.className = "nx-toggle-chevron";
      chevron.contentEditable = "false";
      // The button is chrome, not content, so ProseMirror must not try to map a
      // document position onto it or place the caret inside it.
      chevron.setAttribute("data-drag-handle", "false");
      const paint = (open: boolean) => {
        chevron.innerHTML =
          '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>';
        chevron.setAttribute("aria-expanded", open ? "true" : "false");
        chevron.setAttribute("aria-label", open ? "Collapse section" : "Expand section");
        chevron.title = open ? "Collapse" : "Expand";
      };
      paint(node.attrs.open);

      chevron.addEventListener("mousedown", (event) => {
        // mousedown, not click: ProseMirror has already moved the selection by
        // the time click fires, which would scroll the page to the caret.
        event.preventDefault();
        event.stopPropagation();
        if (typeof getPos !== "function") return;
        const pos = getPos();
        if (pos === undefined) return;
        const current = editor.state.doc.nodeAt(pos);
        if (!current) return;
        editor.view.dispatch(
          editor.state.tr.setNodeMarkup(pos, undefined, {
            ...current.attrs,
            open: !current.attrs.open,
          }),
        );
      });

      // The summary and the body are both ProseMirror content and must live in
      // one contentDOM in schema order, so the chevron sits beside that column
      // rather than inside it. The grid in globals.css lines it up with the
      // first line of the title.
      const content = document.createElement("div");
      content.className = "nx-toggle-content";

      dom.append(chevron, content);

      return {
        dom,
        contentDOM: content,
        update(updated) {
          if (updated.type.name !== "toggle") return false;
          dom.setAttribute("data-open", updated.attrs.open ? "true" : "false");
          paint(updated.attrs.open);
          return true;
        },
        // Clicks on the chevron are ours; everything else belongs to the editor.
        stopEvent: (event) => event.target === chevron || chevron.contains(event.target as globalThis.Node),
        ignoreMutation: (mutation) =>
          mutation.target === chevron || chevron.contains(mutation.target as globalThis.Node),
      };
    };
  },
});

/** The three nodes, in the order the editor wants them registered. */
export const ToggleExtensions = [Toggle, ToggleSummary, ToggleBody];
