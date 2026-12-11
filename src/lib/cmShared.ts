import {
  EditorState,
  RangeSetBuilder,
  StateEffect,
  StateField,
  type Extension,
} from "@codemirror/state";
import { indentUnit } from "@codemirror/language";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  crosshairCursor,
  highlightWhitespace,
  rectangularSelection,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";
import type { MutableRefObject } from "react";

export interface CursorPosition {
  line: number;
  col: number;
}

export interface SearchHighlightRange {
  from: number;
  to: number;
}

export interface SearchHighlightPayload {
  ranges: SearchHighlightRange[];
  activeIndex: number;
}

export const setSearchHighlightEffect = StateEffect.define<SearchHighlightPayload | null>();

const matchMark = Decoration.mark({ class: "cm-folio-find-match" });
const activeMatchMark = Decoration.mark({ class: "cm-folio-find-active" });

export const searchHighlightField = StateField.define<DecorationSet>({
  create() {
    return Decoration.none;
  },
  update(decorations, tr) {
    let next = tr.docChanged ? decorations.map(tr.changes) : decorations;
    for (const effect of tr.effects) {
      if (effect.is(setSearchHighlightEffect)) {
        const payload = effect.value;
        if (!payload || payload.ranges.length === 0) {
          next = Decoration.none;
        } else {
          const docLen = tr.state.doc.length;
          const builder = new RangeSetBuilder<Decoration>();
          // Ranges must be sorted by `from` for RangeSetBuilder
          const clamped = payload.ranges
            .map((r, idx) => ({
              from: Math.max(0, Math.min(r.from, docLen)),
              to: Math.max(0, Math.min(r.to, docLen)),
              isActive: idx === payload.activeIndex,
            }))
            .filter((r) => r.to > r.from)
            .sort((a, b) => a.from - b.from || a.to - b.to);
          for (const item of clamped) {
            builder.add(item.from, item.to, item.isActive ? activeMatchMark : matchMark);
          }
          next = builder.finish();
        }
      }
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

export function dispatchSearchHighlights(
  view: EditorView | undefined,
  ranges: SearchHighlightRange[],
  activeIndex: number,
): void {
  if (!view) return;
  // Guard: only dispatch if the editor actually installed searchHighlightField
  if (view.state.field(searchHighlightField, false) === undefined) return;
  view.dispatch({
    effects: setSearchHighlightEffect.of(
      ranges.length > 0 ? { ranges, activeIndex } : null,
    ),
  });
}

export function createCursorPositionExtension(
  callbackRef: MutableRefObject<((pos: CursorPosition) => void) | undefined>,
): Extension {
  return ViewPlugin.fromClass(
    class {
      private lastLine = -1;
      private lastCol = -1;
      private destroyed = false;

      constructor(view: EditorView) {
        queueMicrotask(() => {
          if (!this.destroyed) {
            this.emit(view);
          }
        });
      }

      update(update: ViewUpdate) {
        if (!update.selectionSet && !update.docChanged) return;
        this.emit(update.view);
      }

      destroy() {
        this.destroyed = true;
      }

      private emit(view: EditorView) {
        const cb = callbackRef.current;
        if (!cb) return;
        const head = view.state.selection.main.head;
        const lineObj = view.state.doc.lineAt(head);
        const line = lineObj.number;
        const col = head - lineObj.from + 1;
        if (line !== this.lastLine || col !== this.lastCol) {
          this.lastLine = line;
          this.lastCol = col;
          cb({ line, col });
        }
      }
    },
  );
}

export function createSharedEditorExtensions(options: {
  wordWrap?: boolean;
  showWhitespace?: boolean;
  tabSize?: number;
  enableMultiCursor?: boolean;
}): Extension[] {
  const tabSize = options.tabSize ?? 2;
  const exts: Extension[] = [
    searchHighlightField,
    EditorState.tabSize.of(tabSize),
    indentUnit.of(" ".repeat(tabSize)),
  ];
  if (options.enableMultiCursor !== false) {
    exts.push(
      EditorState.allowMultipleSelections.of(true),
      rectangularSelection(),
      crosshairCursor(),
    );
  }
  if (options.wordWrap) {
    exts.push(EditorView.lineWrapping);
  }
  if (options.showWhitespace) {
    exts.push(highlightWhitespace());
  }
  return exts;
}
