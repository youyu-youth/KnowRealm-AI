// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { LinkPlugin } from "@platejs/link/react";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { createPlateEditor, Plate, PlateContent } from "platejs/react";
import { expect, it, vi } from "vitest";
import { DocumentToolbar } from "@/features/documents/DocumentToolbar";
import { renderWithQuery } from "@/test/test-utils";

it("输入网址期间光标变化后，链接仍插在打开工具时的位置", async () => {
  const editor = createPlateEditor({
    plugins: [LinkPlugin],
    value: [
      { type: "p", children: [{ text: "首段" }] },
      { type: "p", children: [{ text: "左右" }] },
    ],
  });
  renderWithQuery(
    <Plate editor={editor}>
      <DocumentToolbar onInsertReference={vi.fn()} />
      <PlateContent />
    </Plate>,
  );
  const link = screen.getByRole("button", { name: "链接" });
  expect(link).toBeDisabled();
  act(() => editor.tf.select({ path: [1, 0], offset: 1 }));
  await waitFor(() => expect(link).toBeEnabled());
  fireEvent.click(link);
  const url = "https://example.com";
  fireEvent.change(screen.getByRole("textbox", { name: "链接" }), {
    target: { value: url },
  });
  act(() => editor.tf.select({ path: [0, 0], offset: 0 }));
  fireEvent.click(screen.getByRole("button", { name: "插入" }));

  await waitFor(() =>
    expect(editor.children).toMatchObject([
      { children: [{ text: "首段" }] },
      { children: [{ text: "左" }, { type: "a", url }, { text: "右" }] },
    ]),
  );
});
