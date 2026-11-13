import { useRef, useState, type RefObject } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { ChatMessage } from "@/features/chat/api/types";
import type {
  BoundInput,
  PreparedInput,
} from "@/features/chat/boundInputStore";
import { documentApi } from "@/features/documents/api";
import { pendingDocument } from "@/features/documents/documentDraft";
import { useWorkbench } from "@/features/workbench/WorkbenchContext";

type Destination = NonNullable<
  NonNullable<BoundInput["digest"]>["destination"]
>;

export function ConversationDigestDialog({
  messages,
  submit,
  error,
  returnFocus,
  onClose,
}: {
  messages: ChatMessage[];
  submit: (binding: PreparedInput) => Promise<boolean>;
  error: string | null;
  returnFocus: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const workspace = useWorkbench();
  const documents =
    workspace?.items.filter((item) => item.kind === "document") ?? [];
  const [selected, setSelected] = useState<string[]>([]);
  const [destination, setDestination] = useState<Destination>("new");
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);
  const [submitFailed, setSubmitFailed] = useState(false);
  const [localError, setLocalError] = useState("");
  const prepared = useRef<PreparedInput | null>(null);
  const selectedIds = messages
    .filter((message) => selected.includes(message.id))
    .map((message) => message.id);
  const time = new Intl.DateTimeFormat(i18n.language, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  async function generate() {
    setBusy(true);
    setSubmitFailed(false);
    setLocalError("");
    try {
      if (!prepared.current) {
        const doc =
          destination === "new" ? null : await documentApi.get(target);
        const local = doc ? pendingDocument(queryClient, doc.id) : null;
        if (local) {
          setLocalError(t("documents.aiEdit.saveFirst"));
          return;
        }
        prepared.current = {
          persistent: false,
          input: {
            digest: { destination, message_ids: selectedIds },
            document_target: doc
              ? { document_id: doc.id, revision: doc.revision }
              : null,
          },
          documentBody: doc?.body,
        };
      }
      if (await submit(prepared.current)) onClose();
      else setSubmitFailed(true);
    } catch (cause) {
      setLocalError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent
        className="max-h-[85dvh] overflow-y-auto"
        finalFocus={returnFocus}
      >
        <DialogHeader>
          <DialogTitle>{t("chat.digest.action")}</DialogTitle>
        </DialogHeader>
        <fieldset disabled={busy} className="min-w-0">
          <legend className="text-label mb-2">
            {t("chat.digest.selected", { count: selectedIds.length })}
          </legend>
          <div className="border-border-subtle max-h-60 overflow-y-auto border-y">
            {messages.map((message) => (
              <label
                key={message.id}
                className="hover:bg-surface-subtle flex min-w-0 cursor-pointer items-start gap-3 px-2 py-2"
              >
                <Checkbox
                  checked={selected.includes(message.id)}
                  disabled={
                    selectedIds.length >= 100 && !selected.includes(message.id)
                  }
                  onCheckedChange={(checked) => {
                    prepared.current = null;
                    setSelected((current) =>
                      checked
                        ? [...current, message.id]
                        : current.filter((id) => id !== message.id),
                    );
                  }}
                />
                <span className="grid min-w-0 gap-1">
                  <span className="text-label text-muted-foreground">
                    {t(`chat.digest.role.${message.role}`)}{" "}
                    {time.format(new Date(message.created_at))}
                  </span>
                  <span className="text-body line-clamp-2 break-words">
                    {message.content}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        {documents.length > 0 ? (
          <fieldset disabled={busy} className="grid min-w-0 gap-2">
            <legend className="text-label mb-2">
              {t("chat.digest.destination")}
            </legend>
            <div className="flex flex-wrap gap-2">
              {(["new", "append", "organize"] as const).map((value) => (
                <Button
                  key={value}
                  size="sm"
                  variant={destination === value ? "secondary" : "ghost"}
                  aria-pressed={destination === value}
                  onClick={() => {
                    prepared.current = null;
                    setDestination(value);
                  }}
                >
                  {t(`chat.digest.${value}`)}
                </Button>
              ))}
            </div>
            {destination !== "new" ? (
              <Select
                value={target || null}
                items={documents.map((doc) => ({
                  value: doc.id,
                  label: doc.title,
                }))}
                onValueChange={(value) => {
                  prepared.current = null;
                  setTarget(value ?? "");
                }}
              >
                <SelectTrigger
                  aria-label={t("chat.digest.target")}
                  className="w-full min-w-0"
                >
                  <SelectValue placeholder={t("chat.digest.target")} />
                </SelectTrigger>
                <SelectContent alignItemWithTrigger={false}>
                  {documents.map((doc) => (
                    <SelectItem key={doc.id} value={doc.id}>
                      {doc.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}
          </fieldset>
        ) : null}
        {localError || (submitFailed && error) ? (
          <p role="alert" className="text-label text-destructive break-words">
            {localError || error}
          </p>
        ) : null}
        <DialogFooter>
          <Button
            disabled={
              busy || !selectedIds.length || (destination !== "new" && !target)
            }
            onClick={() => void generate()}
          >
            {t(busy ? "chat.digest.QUEUED" : "chat.digest.generate")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
