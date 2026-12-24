import { FileInput, FolderOpen, FileOutput, ChevronDown } from "lucide-react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { PlateEditor } from "platejs/react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { DocumentCaptureReceipt } from "@/features/documents/DocumentCaptureReceipt";
import { DocumentImportDialog } from "@/features/document-import/DocumentImportDialog";
import type { CaptureBatchAccepted } from "@/features/document-import/api/captureBatches";
import type { DocumentContent } from "@/features/documents/api";
import {
  markdownAccept,
  type useDocumentFiles,
} from "@/features/documents/useDocumentFiles";
import { buildExportFileName } from "@/features/records/export/serializers";
import {
  chooseMarkdownSavePath,
  writeMarkdownFile,
} from "@/services/tauri/learningAssetExport";

export function DocumentFileMenu({
  content,
  editor,
  files,
  readOnly,
  courseId,
}: {
  content: DocumentContent;
  editor: PlateEditor;
  files: ReturnType<typeof useDocumentFiles>;
  readOnly: boolean;
  courseId?: string | null;
}) {
  const { t } = useTranslation();
  const trigger = useRef<HTMLButtonElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [confirmExport, setConfirmExport] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportStatus, setExportStatus] = useState("");
  const [batch, setBatch] = useState<CaptureBatchAccepted | null>(null);

  async function exportMarkdown() {
    setExporting(true);
    setExportStatus("");
    try {
      const { exportDocumentMarkdown } =
        await import("@/features/documents/documentMarkdown");
      const markdown = exportDocumentMarkdown(editor, content, {
        answer: t("documents.files.answer"),
        knowledge_point: t("documents.references.knowledge_point"),
        quiz: t("documents.references.quiz"),
      });
      const path = await chooseMarkdownSavePath(
        buildExportFileName(content.title, "", t("documents.untitled")),
      );
      if (path) {
        await writeMarkdownFile(path, markdown);
        setExportStatus(t("documents.files.exported"));
      }
    } catch {
      setExportStatus(t("documents.files.exportFailed"));
    } finally {
      setExporting(false);
      setConfirmExport(false);
    }
  }

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2">
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button ref={trigger} variant="ghost" size="sm" />}
        >
          {t("documents.files.menu")}
          <ChevronDown
            aria-hidden="true"
            className="text-muted-foreground size-3.5"
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          className="document-menu"
          sideOffset={6}
          align="start"
        >
          <DropdownMenuItem
            disabled={readOnly}
            onClick={() => picker.current?.click()}
          >
            <FileInput aria-hidden="true" />
            {t("documents.files.importMarkdown")}
          </DropdownMenuItem>
          <DropdownMenuItem disabled={readOnly} onClick={files.openCapture}>
            <FolderOpen aria-hidden="true" />
            {t("documents.files.importCapture")}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => setConfirmExport(true)}>
            <FileOutput aria-hidden="true" />
            {t("documents.files.exportMarkdown")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <input
        hidden
        ref={picker}
        type="file"
        multiple
        accept={markdownAccept}
        onChange={(event) => {
          void files.importFiles(Array.from(event.currentTarget.files ?? []));
          event.currentTarget.value = "";
        }}
      />
      <span role="status" className="text-label text-muted-foreground">
        {files.announcement}
      </span>
      <span role="status" className="text-label text-muted-foreground">
        {exportStatus}
      </span>
      {batch ? (
        <DocumentCaptureReceipt key={batch.record_id} batch={batch} />
      ) : null}
      {files.captureFiles ? (
        <DocumentImportDialog
          className="document-overlay"
          open
          initialCourseId={courseId}
          initialFiles={files.captureFiles}
          returnFocus={trigger}
          onOpenChange={(open) => {
            if (!open) files.closeCapture();
          }}
          onAccepted={setBatch}
        />
      ) : null}
      <Dialog
        open={confirmExport}
        onOpenChange={(open) => {
          if (!exporting) setConfirmExport(open);
        }}
      >
        <DialogContent
          className="document-overlay sm:max-w-lg"
          finalFocus={trigger}
          showCloseButton={false}
        >
          <DialogHeader>
            <DialogTitle>{t("documents.files.exportMarkdown")}</DialogTitle>
            <DialogDescription>
              {t("documents.files.exportScope")}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose
              render={<Button variant="ghost" disabled={exporting} />}
            >
              {t("documents.cancel")}
            </DialogClose>
            <Button
              className="document-primary"
              disabled={exporting}
              onClick={() => void exportMarkdown()}
            >
              {t("documents.files.exportConfirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
