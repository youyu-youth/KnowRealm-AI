import type { TElement } from "platejs";
import { useEditorSelector } from "platejs/react";

export function useReferencePosition(element: TElement) {
  return useEditorSelector(
    (editor) => {
      const path = editor.api.findPath(element);
      let up = path ? path[0] - 1 : -1;
      let down = path ? path[0] + 1 : editor.children.length;
      const blank = (index: number) =>
        editor.children[index].type === "p" &&
        editor.api.isEmpty(editor.children[index]);
      while (up >= 0 && blank(up)) up--;
      while (down < editor.children.length && blank(down)) down++;
      return { path, up, down };
    },
    [element],
  );
}
