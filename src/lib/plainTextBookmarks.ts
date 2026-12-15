import { invertedEffects, isolateHistory } from "@codemirror/commands";
import {
  RangeSet,
  RangeSetBuilder,
  StateEffect,
  StateField,
  type EditorState,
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

const setBookmarksEffect = StateEffect.define<number[]>();

export type WholeDocBookmarkStrategy = "preserve" | "clear" | number[];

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
      } else if (effect.is(setBookmarksEffect)) {
        const builder = new RangeSetBuilder<GutterMarker>();
        const uniqueSorted = Array.from(
          new Set(
            effect.value.filter(
              (n) => Number.isInteger(n) && n >= 1 && n <= tr.state.doc.lines,
            ),
          ),
        ).sort((a, b) => a - b);
        for (const lineNum of uniqueSorted) {
          const line = tr.state.doc.line(lineNum);
          builder.add(line.from, line.from, bookmarkMarker);
        }
        next = builder.finish();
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

export function setBookmarkedLines(view: EditorView, lineNumbers: number[]): boolean {
  view.dispatch({
    effects:
      lineNumbers.length > 0
        ? setBookmarksEffect.of(lineNumbers)
        : clearBookmarksEffect.of(null),
  });
  return true;
}

/**
 * Dispatch a full-document text replacement atomically with an explicit bookmark policy:
 * - `"preserve"`: restores existing 1-based bookmarked line numbers when line count is unchanged
 *   (e.g. Trim, Add Prefix/Suffix, Case transforms), or clears if line count changed unexpectedly;
 * - `"clear"`: clears bookmarks cleanly in the same transaction so deleted/reordered Line 1
 *   never leaves a ghost bookmark on an unrelated Line 1;
 * - `number[]`: restores an explicit list of 1-based line numbers on the post-change document.
 */
export function dispatchWholeDocWithBookmarks(
  view: EditorView,
  nextLfText: string,
  strategy: WholeDocBookmarkStrategy = "clear",
): void {
  let targetLines: number[] = [];
  if (Array.isArray(strategy)) {
    targetLines = strategy;
  } else if (strategy === "preserve") {
    const prevLines = view.state.doc.lines;
    const nextLineCount = nextLfText.split("\n").length;
    if (nextLineCount === prevLines) {
      targetLines = getBookmarkedLineNumbers(view);
    }
  }
  view.dispatch({
    changes: { from: 0, to: view.state.doc.length, insert: nextLfText },
    effects:
      targetLines.length > 0
        ? setBookmarksEffect.of(targetLines)
        : clearBookmarksEffect.of(null),
    annotations: isolateHistory.of("full"),
  });
}

export function getBookmarkedLines(state: EditorState): number[] {
  const marks = state.field(bookmarkStateField, false);
  if (!marks) return [];
  const lineSet = new Set<number>();
  const iter = marks.iter();
  while (iter.value) {
    const line = state.doc.lineAt(Math.min(iter.from, state.doc.length));
    lineSet.add(line.number);
    iter.next();
  }
  return Array.from(lineSet).sort((a, b) => a - b);
}

export function getBookmarkedLineNumbers(view: EditorView): number[] {
  return getBookmarkedLines(view.state);
}

const bookmarkInvertedEffects = invertedEffects.of((tr) => {
  if (!tr.docChanged) return [];
  const hasWholeDocBookmarkEffect = tr.effects.some(
    (effect) => effect.is(setBookmarksEffect) || effect.is(clearBookmarksEffect),
  );
  if (!hasWholeDocBookmarkEffect) return [];
  const prevLines = getBookmarkedLines(tr.startState);
  return [
    prevLines.length > 0
      ? setBookmarksEffect.of(prevLines)
      : clearBookmarksEffect.of(null),
  ];
});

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
    bookmarkInvertedEffects,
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
