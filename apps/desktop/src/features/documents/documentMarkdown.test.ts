import { describe, expect, it } from "vitest";
import { createSlateEditor } from "platejs";
import { BaseLinkPlugin } from "@platejs/link";
import { BaseListPlugin } from "@platejs/list-classic";
import { BaseInlineEquationPlugin } from "@platejs/math";
import type { DocumentContent } from "@/features/documents/api";
import {
  exportDocumentMarkdown,
  importDocumentMarkdown,
} from "@/features/documents/documentMarkdown";

describe("工作稿 Markdown 交换", () => {
  const editor = createSlateEditor({
    plugins: [BaseLinkPlugin, BaseInlineEquationPlugin, BaseListPlugin],
  });
  it("交换基础结构，未知和危险内容保留为惰性原文", () => {
    const raw = "<script>window.imported = true</script>";
    const input = [
      "# 中文标题",
      "正文含 **重点** 和 [链接](https://example.org) 与 $x^2$",
      "3. 第一项\n   - 子项",
      "| 表头 | 对齐 |\n| --- | ---: |\n| 甲 | 乙 |",
      "```python\nprint('中文')\n```",
      "$$\ny = x^2\n$$",
      raw,
      "这一段 [危险](javascript:alert%281%29) 原样保留。",
    ].join("\n\n");
    const body = importDocumentMarkdown(editor, input);
    expect(body.map((node) => node.type)).toEqual([
      "h1",
      "p",
      "ol",
      "table",
      "code_block",
      "equation",
      "markdown_opaque",
      "markdown_opaque",
    ]);
    expect(body[6]).toMatchObject({ raw, children: [{ text: "" }] });
    const markdown = exportDocumentMarkdown(
      editor,
      { title: "测试", format_version: 1, body },
      { answer: "回答摘录", knowledge_point: "知识点", quiz: "习题" },
    );
    expect(markdown).toContain("# 中文标题");
    expect(markdown).toContain("**重点**");
    expect(markdown).toContain("[链接](https://example.org)");
    expect(markdown).toContain("3. 第一项");
    expect(markdown).toContain("```python\nprint('中文')");
    expect(markdown).toContain("$$\ny = x^2\n$$");
    expect(markdown).toContain("```text\n" + raw + "\n```");
    const restored = importDocumentMarkdown(editor, markdown);
    expect(restored.slice(0, 6).map((node) => node.type)).toEqual(
      body.slice(0, 6).map((node) => node.type),
    );
    expect(restored[3].align).toEqual([null, "right"]);
  });

  it("把三类引用降级为静态内容，保留未知节点，且不修改原稿", () => {
    const body: DocumentContent["body"] = [
      {
        id: "answer",
        type: "answer_reference",
        children: [{ text: "" }],
        excerpt: {
          session_id: "chat",
          message_id: "message",
          content: "用户保存的摘录",
          citations: [
            { index: 1, title: "已存来源", quote: "不重新公开的原文" },
          ],
        },
      },
      ...(["knowledge_point", "quiz"] as const).map((kind) => ({
        id: kind,
        type: "object_reference",
        children: [{ text: "" }],
        reference: {
          kind,
          title: "原对象",
          record_id: "record",
          object_id: kind,
        },
      })),
      {
        id: "future",
        type: "future_node",
        metadata: { v: 2 },
        children: [{ text: "未来内容" }],
      },
      {
        id: "styled",
        type: "p",
        futureStyle: "存档样式",
        children: [{ text: "带未知属性" }],
      },
    ];
    body.push({
      id: "nested",
      type: "future_node",
      children: [body[0]],
    });
    const original = structuredClone(body);
    const markdown = exportDocumentMarkdown(
      editor,
      { title: "测试", format_version: 1, body },
      { answer: "回答摘录", knowledge_point: "知识点", quiz: "习题" },
    );
    expect(markdown).toContain("[回答摘录](/chat/chat?message=message)");
    expect(markdown).toContain("> 用户保存的摘录");
    expect(markdown).toContain("已存来源");
    expect(markdown).not.toContain("不重新公开的原文");
    expect(markdown).toContain("[知识点: 原对象]");
    expect(markdown).toContain("[习题: 原对象]");
    expect(markdown).toContain('"type": "future_node"');
    expect(markdown).toContain("未来内容");
    expect(markdown).toContain('"futureStyle": "存档样式"');
    expect(body).toEqual(original);
    const reimported = importDocumentMarkdown(editor, markdown);
    expect(reimported.map((node) => node.type)).not.toContain(
      "object_reference",
    );
    expect(reimported.flatMap((node) => node.children)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          url: "/records/record?tab=knowledge-points&assetId=knowledge_point",
        }),
        expect.objectContaining({
          url: "/records/record?tab=quiz&assetId=quiz",
        }),
      ]),
    );
    body[0].children = [
      {
        id: "edited",
        type: "p",
        children: [{ text: "编辑后的摘录", bold: true }],
      },
    ];
    const edited = exportDocumentMarkdown(
      editor,
      { title: "测试", format_version: 1, body: body.slice(0, 1) },
      { answer: "回答摘录", knowledge_point: "知识点", quiz: "习题" },
    );
    expect(edited).toContain("> **编辑后的摘录**");
    expect(edited).not.toContain("用户保存的摘录");
  });

  it("把标准引用式链接转换成带标题的普通链接", () => {
    const body = importDocumentMarkdown(
      editor,
      '[https://example.org][ref]\n\n[ref]: https://example.org "来源"',
    );
    expect(body).toHaveLength(1);
    expect(body[0].children).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: "a",
          url: "https://example.org",
          title: "来源",
        }),
      ]),
    );
    const markdown = exportDocumentMarkdown(
      editor,
      { title: "测试", format_version: 1, body },
      { answer: "回答摘录", knowledge_point: "知识点", quiz: "习题" },
    );
    expect(markdown).toContain('https://example.org "来源"');
  });
});
