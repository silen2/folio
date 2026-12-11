import {
  RangeSet,
  RangeSetBuilder,
  StateEffect,
  StateField,
  type Extension,
} from "@codemirror/state";
import {
  Decoration,
  EditorView,
  GutterMarker,
  gutter,
} from "@codemirror/view";

const toggleBookmarkEffect = StateEffect.define<{ pos: number }>({
  map: (val, mapping) => ({ pos: mapping.mapPos(val.pos) }),
});

const clearBookmarksEffect = StateEffect.define<null>();

class BookmarkMarker extends GutterMarker {
  toDOM(): HTMLElement {
    const dot = document.createElement("span");
    dot.className = "cm-bookmark-dot";
    dot.setAttribute("aria-hidden", "true");
    return dot;
  }
}

const bookmarkMarker = new BookmarkMarker();
const bookmarkLineDeco = Decoration.line({ class: "cm-bookmarked-line" });

export const bookmarkStateField = StateField.define<RangeSet<GutterMarker>>({
  create() {
    return RangeSet.empty;
  },
  update(bookmarks, tr) {
    let next = bookmarks.map(tr.changes);
    for (const effect of tr.effects) {
      if (effect.is(clearBookmarksEffect)) {
        next = RangeSet.empty;
      } else if (effect.is(toggleBookmarkEffect)) {
        const line = tr.state.doc.lineAt(Math.min(effect.value.pos, tr.state.doc.length));
        let exists = false;
        next.between(line.from, line.from, () => {
          exists = true;
        });
        if (exists) {
          next = next.update({
            filter: (from) => from !== line.from,
          });
        } else {
          next = next.update({
            add: [bookmarkMarker.range(line.from)],
          });
        }
      }
    }
    return next;
  },
});

const bookmarkLineDecorations = EditorView.decorations.compute([bookmarkStateField], (state) => {
  const marks = state.field(bookmarkStateField);
  const builder = new RangeSetBuilder<Decoration>();
  const iter = marks.iter();
  while (iter.value) {
    const line = state.doc.lineAt(Math.min(iter.from, state.doc.length));
    builder.add(line.from, line.from, bookmarkLineDeco);
    iter.next();
  }
  return builder.finish();
});

export function toggleBookmarkAtPos(view: EditorView, pos?: number): boolean {
  const targetPos = pos ?? view.state.selection.main.head;
  view.dispatch({
    effects: toggleBookmarkEffect.of({ pos: targetPos }),
  });
  return true;
}

export function clearAllBookmarks(view: EditorView): boolean {
  view.dispatch({
    effects: clearBookmarksEffect.of(null),
  });
  return true;
}

export function getBookmarkedLineNumbers(view: EditorView): number[] {
  const marks = view.state.field(bookmarkStateField, false);
  if (!marks) return [];
  const lineSet = new Set<number>();
  const iter = marks.iter();
  while (iter.value) {
    const line = view.state.doc.lineAt(Math.min(iter.from, view.state.doc.length));
    lineSet.add(line.number);
    iter.next();
  }
  return Array.from(lineSet).sort((a, b) => a - b);
}

export function jumpBookmark(view: EditorView, direction: "next" | "prev"): boolean {
  const lines = getBookmarkedLineNumbers(view);
  if (lines.length === 0) return false;
  const currentLine = view.state.doc.lineAt(view.state.selection.main.head).number;
  let targetLine: number;
  if (direction === "next") {
    targetLine = lines.find((n) => n > currentLine) ?? lines[0];
  } else {
    const rev = [...lines].reverse();
    targetLine = rev.find((n) => n < currentLine) ?? lines[lines.length - 1];
  }
  const lineObj = view.state.doc.line(targetLine);
  view.dispatch({
    selection: { anchor: lineObj.from },
    scrollIntoView: true,
  });
  view.focus();
  return true;
}

export function buildBookmarkExtension(onCountChange?: (count: number) => void): Extension[] {
  const extensions: Extension[] = [
    bookmarkStateField,
    bookmarkLineDecorations,
    gutter({
      class: "cm-bookmark-gutter",
      markers: (v) => v.state.field(bookmarkStateField),
      initialSpacer: () => bookmarkMarker,
      domEventHandlers: {
        mousedown(view, line) {
          toggleBookmarkAtPos(view, line.from);
          return true;
        },
      },
    }),
  ];

  if (onCountChange) {
    let lastCount = -1;
    extensions.push(
      EditorView.updateListener.of((update) => {
        const count = getBookmarkedLineNumbers(update.view).length;
        if (count !== lastCount) {
          lastCount = count;
          onCountChange(count);
        }
      }),
    );
  }

  return extensions;
}
