import { useEffect, useRef } from "react";
import { useNavigate } from "@tanstack/react-router";
import katex from "katex";
import {
  PlateElement,
  type PlateElementProps,
  useEditorRef,
  useReadOnly,
} from "platejs/react";
import { useTranslation } from "react-i18next";
import { Input } from "@/components/ui/input";
import { opaqueMarkdownType } from "@/features/documents/documentNodes";

function DocumentSourceLink({
  url,
  route,
  id,
  query,
  ...props
}: PlateElementProps & {
  url: string;
  route: string;
  id: string;
  query?: string;
}) {
  const navigate = useNavigate();
  return (
    <PlateElement
      {...props}
      as="a"
      className="text-primary underline underline-offset-4"
      attributes={{
        ...props.attributes,
        href: url,
        onClick: (event) => {
          event.preventDefault();
          const search = new URLSearchParams(query);
          if (route === "chat") {
            void navigate({
              to: "/chat/$sessionId",
              params: { sessionId: id },
              search: { message: search.get("message") ?? undefined },
            });
            return;
          }
          const tab = search.get("tab");
          void navigate({
            to: "/records/$recordId",
            params: { recordId: id },
            search: {
              tab:
                tab === "quiz" || tab === "knowledge-points"
                  ? tab
                  : "transcript",
              assetId: search.get("assetId") ?? undefined,
            },
          });
        },
      }}
    />
  );
}

export function DocumentNode(props: PlateElementProps) {
  const { element } = props;
  const editor = useEditorRef();
  const readOnly = useReadOnly();
  const { t } = useTranslation();
  const math = useRef<HTMLSpanElement>(null);
  const expression =
    typeof element.texExpression === "string" ? element.texExpression : "";
  const equation =
    element.type === "equation" || element.type === "inline_equation";
  useEffect(() => {
    if (equation && math.current)
      katex.render(expression, math.current, {
        throwOnError: false,
        trust: false,
        displayMode: element.type === "equation",
      });
  }, [equation, expression, element.type]);
  if (element.type === opaqueMarkdownType)
    return (
      <PlateElement {...props} className="bg-surface-subtle my-3 p-3">
        <details contentEditable={false}>
          <summary className="text-label cursor-pointer">
            {t("documents.files.opaque")}
          </summary>
          <pre className="mt-2 overflow-auto text-sm break-words whitespace-pre-wrap">
            {typeof element.raw === "string"
              ? element.raw
              : JSON.stringify(element.raw)}
          </pre>
        </details>
        {props.children}
      </PlateElement>
    );
  if (equation)
    return (
      <PlateElement
        {...props}
        as={element.type === "inline_equation" ? "span" : "div"}
      >
        <span
          contentEditable={false}
          className="inline-block max-w-full overflow-x-auto p-2"
        >
          <span ref={math} />
          {!readOnly ? (
            <Input
              aria-label={t("documents.formula")}
              value={expression}
              onChange={(event) =>
                editor.tf.setNodes(
                  { texExpression: event.target.value },
                  { at: editor.api.findPath(element) },
                )
              }
            />
          ) : null}
        </span>
        {props.children}
      </PlateElement>
    );
  if (element.type === "a") {
    const url = typeof element.url === "string" ? element.url : "";
    const source = /^\/(chat|records)\/([\w-]+)(?:\?([^#]*))?$/u.exec(url);
    if (source)
      return (
        <DocumentSourceLink
          {...props}
          url={url}
          route={source[1]}
          id={source[2]}
          query={source[3]}
        />
      );
    const external = /^(https?:|mailto:)/i.test(url);
    return (
      <PlateElement
        {...props}
        as={external ? "a" : "span"}
        attributes={{
          ...props.attributes,
          ...(external
            ? { href: url, target: "_blank", rel: "noopener noreferrer" }
            : {}),
          title: typeof element.title === "string" ? element.title : url,
        }}
        className={
          external ? "text-primary underline underline-offset-4" : undefined
        }
      />
    );
  }
  const tags = {
    p: "p",
    h1: "h1",
    h2: "h2",
    h3: "h3",
    h4: "h4",
    h5: "h5",
    h6: "h6",
    blockquote: "blockquote",
    ul: "ul",
    ol: "ol",
    li: "li",
    lic: "div",
    code_block: "pre",
    code_line: "div",
    table: "table",
    tr: "tr",
    td: "td",
    th: "th",
  } as const;
  const tag = tags[element.type as keyof typeof tags] ?? "div";
  return (
    <PlateElement
      {...props}
      as={tag}
      attributes={{
        ...props.attributes,
        ...(element.type === "ol" && typeof element.start === "number"
          ? { start: element.start }
          : {}),
      }}
      className={
        element.type.startsWith("h")
          ? "text-ink-strong mt-6 mb-3 text-lg font-semibold"
          : element.type === "code_block"
            ? "bg-surface-subtle my-3 overflow-x-auto rounded-md p-3 font-mono text-sm whitespace-pre"
            : element.type === "ul"
              ? "my-2 list-disc pl-6"
              : element.type === "ol"
                ? "my-2 list-decimal pl-6"
                : element.type === "td" || element.type === "th"
                  ? "border-border min-w-24 border p-2 align-top"
                  : element.type === "table"
                    ? "my-3 w-full border-collapse"
                    : "my-1 break-words"
      }
    />
  );
}
