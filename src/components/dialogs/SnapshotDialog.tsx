"use client";

import * as React from "react";
import {
  AlertTriangle,
  Camera,
  DatabaseBackup,
  History,
  RotateCcw,
  Save,
  Trash2,
} from "@/components/ui/icons";
import { useStudioStore } from "@/store/useStudioStore";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/common/Panel";
import { formatBytes, formatRelativeTime } from "@/lib/utils";
import { fill, UI_TEXT } from "@/lib/i18n";

export function SnapshotDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const language = useStudioStore((state) => state.language);
  const t = UI_TEXT[language].snapshot;
  const snapshots = useStudioStore((state) => state.snapshots);
  const dbSize = useStudioStore((state) => state.dbSize);
  const tables = useStudioStore((state) => state.tables);
  const rowCounts = useStudioStore((state) => state.rowCounts);
  const saveSnapshot = useStudioStore((state) => state.saveSnapshot);
  const restoreSnapshot = useStudioStore((state) => state.restoreSnapshot);
  const deleteSnapshot = useStudioStore((state) => state.deleteSnapshot);
  const resetWorkspace = useStudioStore((state) => state.resetWorkspace);
  const refreshSnapshots = useStudioStore((state) => state.refreshSnapshots);
  const backups = useStudioStore((state) => state.backups);
  const refreshBackups = useStudioStore((state) => state.refreshBackups);
  const backupNow = useStudioStore((state) => state.backupNow);
  const restoreBackup = useStudioStore((state) => state.restoreBackup);
  const deleteBackup = useStudioStore((state) => state.deleteBackup);
  const clearBackupsAction = useStudioStore((state) => state.clearBackups);
  const bt = UI_TEXT[language].backups;

  const [name, setName] = React.useState("");
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [confirmReset, setConfirmReset] = React.useState(false);
  const [confirmClearBackups, setConfirmClearBackups] = React.useState(false);
  const totalRows = Object.values(rowCounts).reduce((sum, count) => sum + count, 0);

  React.useEffect(() => {
    if (open) {
      void refreshSnapshots();
      void refreshBackups();
    }
  }, [open, refreshSnapshots, refreshBackups]);

  async function handleSave() {
    await saveSnapshot(name);
    setName("");
  }

  async function handleRestore(id: string) {
    setBusyId(id);
    try {
      await restoreSnapshot(id);
      onOpenChange(false);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <History className="size-4 text-primary" />
            {t.title}
          </DialogTitle>
          <DialogDescription>{t.desc}</DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="flex flex-wrap items-center gap-2 border-b border-border px-5 py-3">
            <Badge variant="outline" className="gap-1 font-mono">
              <DatabaseBackup className="size-3" />
              {formatBytes(dbSize)}
            </Badge>
            <Badge variant="muted">{fill(UI_TEXT[language].studios.er.tables, { n: tables.length })}</Badge>
            <Badge variant="muted">{totalRows} {UI_TEXT[language].grid.rowsCount}</Badge>
            <span className="ml-auto font-mono text-[9.5px] text-muted-foreground">
              IndexedDB · backend-studio-v1
            </span>
          </div>

          <div className="flex gap-2 px-5 py-3">
            <Input
              value={name}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") void handleSave();
              }}
              placeholder={`Checkpoint ${new Date().toLocaleDateString()}`}
              aria-label="Snapshot name"
            />
            <Button size="sm" className="shrink-0" onClick={() => void handleSave()}>
              <Camera />
              {language === "th" ? "บันทึก snapshot" : "Save snapshot"}
            </Button>
          </div>

          <div className="space-y-1.5 px-3 pb-3">
            {snapshots.length === 0 ? (
              <EmptyState
                icon={<Save />}
                title={language === "th" ? "ยังไม่มี snapshot" : "No snapshots yet"}
                description={
                  language === "th"
                    ? "บันทึก checkpoint ก่อนแก้ migration เสี่ยง ๆ แล้วกู้คืนได้ในคลิกเดียว"
                    : "Save a checkpoint before a risky migration, then restore it in one click."
                }
                className="py-12"
              />
            ) : (
              snapshots.map((snapshot) => (
                <div
                  key={snapshot.id}
                  className="flex items-center gap-3 rounded-lg border border-border bg-card px-3 py-2.5"
                >
                  <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary-soft text-primary-soft-foreground">
                    <DatabaseBackup className="size-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[12px] font-medium text-foreground">{snapshot.name}</p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 font-mono text-[9.5px] text-muted-foreground">
                      <span>{formatRelativeTime(snapshot.createdAt)}</span>
                      <span>·</span>
                      <span>{formatBytes(snapshot.size)}</span>
                      <span>·</span>
                      <span>
                        {snapshot.tableCount} tables / {snapshot.rowCount} rows
                      </span>
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busyId !== null}
                      onClick={() => void handleRestore(snapshot.id)}
                    >
                      <RotateCcw />
                      {busyId === snapshot.id ? "Restoring…" : "Restore"}
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Delete snapshot ${snapshot.name}`}
                      className="text-muted-foreground hover:text-danger"
                      onClick={() => void deleteSnapshot(snapshot.id)}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="space-y-2 border-t border-border px-5 py-3">
            <div className="flex items-center gap-2">
              <p className="text-[11.5px] font-medium text-foreground">{bt.title}</p>
              <span className="font-mono text-[9px] text-muted-foreground">{backups.length}</span>
              <Button
                variant="outline"
                size="sm"
                className="ml-auto h-6 gap-1 px-2 text-[9.5px]"
                onClick={() => void backupNow()}
              >
                <DatabaseBackup className="size-3" />
                {bt.backupNow}
              </Button>
            </div>
            <p className="text-[10px] leading-relaxed text-muted-foreground">{bt.desc}</p>
            {backups.length === 0 ? (
              <p className="py-1 text-[10px] text-muted-foreground">{bt.empty}</p>
            ) : (
              <div className="max-h-44 space-y-1.5 overflow-y-auto">
                {backups.map((backup) => (
                  <div
                    key={backup.id}
                    className="flex items-center gap-3 rounded-lg border border-border bg-card px-3 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[11px] font-medium text-foreground">{backup.label}</p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-2 font-mono text-[9px] text-muted-foreground">
                        <span>{formatRelativeTime(backup.at)}</span>
                        <span>·</span>
                        <span>{formatBytes(backup.size)}</span>
                        <span>·</span>
                        <span>{fill(bt.tablesRows, { tables: backup.tableCount, rows: backup.rowCount })}</span>
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-6 px-2 text-[9.5px]"
                        onClick={() => void restoreBackup(backup.id)}
                      >
                        <RotateCcw className="size-3" />
                        {bt.restoreBtn}
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="size-6 text-muted-foreground hover:text-danger"
                        aria-label={`${UI_TEXT[language].common.delete} ${backup.label}`}
                        onClick={() => void deleteBackup(backup.id)}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {backups.length > 0 ? (
              confirmClearBackups ? (
                <div className="flex items-center gap-2">
                  <Button
                    variant="destructive"
                    size="sm"
                    className="h-6 px-2 text-[9.5px]"
                    onClick={() => {
                      setConfirmClearBackups(false);
                      void clearBackupsAction();
                    }}
                  >
                    {bt.confirmYes}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-6 px-1.5 text-[9.5px]"
                    onClick={() => setConfirmClearBackups(false)}
                  >
                    {UI_TEXT[language].common.cancel}
                  </Button>
                </div>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-6 gap-1 px-2 text-[9.5px] text-danger hover:text-danger"
                  onClick={() => setConfirmClearBackups(true)}
                >
                  <Trash2 className="size-3" />
                  {bt.clearAll}
                </Button>
              )
            ) : null}
          </div>

          <div className="border-t border-border bg-surface-sunken/40 px-5 py-3">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
              <div className="min-w-0 flex-1">
                <p className="text-[11.5px] font-medium text-foreground">{t.resetTitle}</p>
                <p className="mt-0.5 text-[10.5px] leading-relaxed text-muted-foreground">{t.resetBody}</p>
                {confirmReset ? (
                  <div className="mt-2 flex items-center gap-2">
                    <Button
                      variant="destructive"
                      size="sm"
                      onClick={() => {
                        setConfirmReset(false);
                        void resetWorkspace();
                        onOpenChange(false);
                      }}
                    >
                      {t.resetYes}
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setConfirmReset(false)}>
                      {UI_TEXT[language].common.cancel}
                    </Button>
                  </div>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    className="mt-2 text-danger"
                    onClick={() => setConfirmReset(true)}
                  >
                    <RotateCcw />
                    {t.resetBtn}
                  </Button>
                )}
              </div>
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
            {UI_TEXT[language].common.close}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
