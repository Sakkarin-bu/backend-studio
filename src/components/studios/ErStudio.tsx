"use client";

import * as React from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  MarkerType,
  MiniMap,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Connection,
  type Edge,
  type NodeTypes,
} from "@xyflow/react";
import {
  GitBranch,
  Info,
  LayoutGrid,
  Link2,
  Plus,
  Rows3,
  Table2,
  Workflow,
} from "@/components/ui/icons";
import { useStudioStore } from "@/store/useStudioStore";
import { topologicalPositions } from "@/lib/db/schema-compiler";
import { StudioHeader } from "@/components/common/StudioHeader";
import { SplitPane } from "@/components/common/SplitPane";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { TableNode, type TableFlowNode } from "@/components/er/TableNode";
import { TableEditor } from "@/components/er/TableEditor";
import { RelationshipDialog, type RelationshipDraft } from "@/components/er/RelationshipDialog";
import { toast } from "@/lib/toast";
import { fill, UI_TEXT } from "@/lib/i18n";

const nodeTypes: NodeTypes = { table: TableNode };

function CanvasInner({
  onEdit,
  onNewTable,
}: {
  onEdit: (id: string) => void;
  onNewTable: () => void;
}) {
  const tables = useStudioStore((state) => state.tables);
  const rowCounts = useStudioStore((state) => state.rowCounts);
  const selectedTableId = useStudioStore((state) => state.selectedTableId);
  const setSelectedTableId = useStudioStore((state) => state.setSelectedTableId);
  const setTablePosition = useStudioStore((state) => state.setTablePosition);
  const language = useStudioStore((state) => state.language);
  const erT = UI_TEXT[language].studios.er;
  const [relationship, setRelationship] = React.useState<RelationshipDraft | null>(null);
  const [aboutOpen, setAboutOpen] = React.useState(false);
  const { fitView } = useReactFlow();

  const [nodes, setNodes, onNodesChange] = useNodesState<TableFlowNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  React.useEffect(() => {
    setNodes(
      tables.map((table) => ({
        id: table.id,
        type: "table" as const,
        position: table.position,
        data: { table, rowCount: rowCounts[table.name] ?? 0 },
        selected: table.id === selectedTableId,
        deletable: false,
      })),
    );
  }, [tables, rowCounts, selectedTableId, setNodes]);

  const computedEdges = React.useMemo<Edge[]>(() => {
    const result: Edge[] = [];
    for (const child of tables) {
      for (const column of child.columns) {
        if (!column.foreignKey) continue;
        const parent = tables.find((table) => table.name === column.foreignKey?.table);
        if (!parent) continue;
        result.push({
          id: `${child.id}:${column.id}`,
          source: child.id,
          target: parent.id,
          type: "smoothstep",
          animated: false,
          label: `${column.name} → ${column.foreignKey.onDelete}`,
          labelStyle: {
            fill: "var(--muted-foreground)",
            fontSize: 9,
            fontFamily: "var(--font-jetbrains), var(--font-sarabun), monospace",
          },
          labelBgStyle: { fill: "var(--card)", fillOpacity: 0.95 },
          labelBgPadding: [4, 2],
          labelBgBorderRadius: 3,
          style: {
            stroke:
              column.foreignKey.onDelete === "CASCADE"
                ? "var(--primary)"
                : column.foreignKey.onDelete === "RESTRICT"
                  ? "var(--warning)"
                  : column.foreignKey.onDelete === "SET NULL"
                    ? "var(--info)"
                    : "var(--border-strong)",
            strokeWidth: 1.4,
            strokeDasharray: column.foreignKey.onDelete === "NO ACTION" ? "4 3" : undefined,
          },
          markerEnd: {
            type: MarkerType.ArrowClosed,
            width: 13,
            height: 13,
            color: "var(--border-strong)",
          },
        });
      }
    }
    return result;
  }, [tables]);

  React.useEffect(() => {
    setEdges(computedEdges);
  }, [computedEdges, setEdges]);

  function onConnect(connection: Connection) {
    if (!connection.source || !connection.target) return;
    const child = tables.find((table) => table.id === connection.source);
    const parent = tables.find((table) => table.id === connection.target);
    if (!child || !parent) return;
    if (child.id === parent.id) {
      toast("Self relationships need the column editor", {
        description: "Pick the foreign key table manually to reference the same table.",
      });
      return;
    }
    setRelationship({ childTableId: child.id, parentTableName: parent.name });
  }

  function onAutoLayout() {
    const positioned = topologicalPositions(tables);
    for (const table of positioned) setTablePosition(table.id, table.position);
    toast("Diagram auto-laid out", {
      description: "Parents placed left of children using topological levels.",
      variant: "success",
    });
    window.setTimeout(() => void fitView({ padding: 0.18, duration: 420 }), 80);
  }

  return (
    <div className="relative h-full w-full">
      <div className="absolute left-3 top-3 z-10 flex items-center gap-1.5 rounded-lg border border-border bg-card/92 p-1 shadow-sm backdrop-blur">
        <Button variant="ghost" size="sm" className="h-7 gap-1.5 px-2 text-[10px]" onClick={onAutoLayout}>
          <LayoutGrid className="size-3" />
          Auto layout
        </Button>
      </div>

      <div className="absolute bottom-3 left-1/2 z-10 hidden -translate-x-1/2 items-center gap-1.5 rounded-lg border border-border bg-card/92 px-2 py-1.5 text-[9px] text-muted-foreground shadow-sm backdrop-blur sm:flex">
        <Link2 className="size-3 text-primary" />
        Drag from child’s right handle to parent
      </div>

      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        nodeTypes={nodeTypes}
        onNodeClick={(_event, node) => {
          setSelectedTableId(node.id);
          onEdit(node.id);
        }}
        onNodeDragStop={(_event, node) => setTablePosition(node.id, node.position)}
        onConnect={onConnect}
        fitView
        fitViewOptions={{ padding: 0.22 }}
        minZoom={0.25}
        maxZoom={1.7}
        deleteKeyCode={null}
        proOptions={{ hideAttribution: true }}
        className="bg-surface-sunken/30"
      >
        <Background variant={BackgroundVariant.Dots} gap={18} size={1} color="var(--grid-dot)" />
        <Controls
          showInteractive={false}
          className="overflow-hidden rounded-lg border border-border bg-card shadow-sm [&_button]:border-border [&_button]:bg-card [&_button:hover]:bg-secondary [&_button_svg]:fill-foreground"
        />
        <MiniMap
          position="top-right"
          pannable
          zoomable
          nodeColor="var(--primary)"
          maskColor="var(--surface-sunken)"
          className="hidden rounded-lg border border-border bg-card sm:block"
        />
        <Panel position="bottom-right">
          <button
            type="button"
            onClick={() => setAboutOpen(true)}
            aria-label={language === "th" ? "เกี่ยวกับแอปนี้" : "About this app"}
            title={language === "th" ? "เกี่ยวกับแอปนี้" : "About this app"}
            className="focus-ring flex size-8 items-center justify-center rounded-lg border border-border bg-card text-foreground shadow-[0_6px_20px_-10px_rgba(0,0,0,0.35)] transition-colors hover:bg-secondary"
          >
            <Info className="size-4" />
          </button>
        </Panel>
      </ReactFlow>

      {tables.length === 0 ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="pointer-events-auto flex flex-col items-center gap-3 rounded-xl border border-border bg-card px-6 py-8 text-center shadow-lg">
            <div className="flex size-11 items-center justify-center rounded-xl bg-primary-soft text-primary-soft-foreground">
              <Table2 className="size-5" />
            </div>
            <div>
              <p className="text-[13px] font-medium text-foreground">{erT.emptyTitle}</p>
              <p className="mt-1 max-w-[30ch] text-[11px] leading-relaxed text-muted-foreground">{erT.emptyBody}</p>
            </div>
            <Button size="sm" onClick={onNewTable}>
              <Plus />
              {erT.createFirst}
            </Button>
          </div>
        </div>
      ) : null}

      <RelationshipDialog draft={relationship} onOpenChange={(open) => !open && setRelationship(null)} />
      <AboutDialog open={aboutOpen} onOpenChange={setAboutOpen} />
    </div>
  );
}

function AboutDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const language = useStudioStore((state) => state.language);
  const th = language === "th";
  const rows: { label: string; value: React.ReactNode }[] = [
    { label: th ? "ผู้พัฒนา" : "Developer", value: "OxFlukeDev" },
    {
      label: th ? "อีเมล" : "Email",
      value: (
        <a href="mailto:rinmmsakk@gmail.com" className="underline decoration-primary/50 underline-offset-2 hover:text-primary">
          rinmmsakk@gmail.com
        </a>
      ),
    },
    { label: th ? "เวอร์ชัน" : "Version", value: "1.0.0" },
    {
      label: th ? "สร้างด้วย" : "Built with",
      value: "Next.js · React · SQLite WASM · Tailwind CSS",
    },
  ];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Info className="size-4 text-primary" />
            {th ? "เกี่ยวกับแอปนี้" : "About this app"}
          </DialogTitle>
          <DialogDescription>{UI_TEXT[language].boot.subtitle}</DialogDescription>
        </DialogHeader>
        <div className="space-y-2 px-5 py-4">
          {rows.map((row) => (
            <div key={row.label} className="flex items-baseline justify-between gap-3 text-[11px]">
              <span className="shrink-0 font-medium text-muted-foreground">{row.label}</span>
              <span className="min-w-0 whitespace-normal break-words text-right font-mono text-[11px] leading-relaxed text-foreground">{row.value}</span>
            </div>
          ))}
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

export function ErStudio() {
  const language = useStudioStore((state) => state.language);
  const t = UI_TEXT[language].studios.er;
  const tables = useStudioStore((state) => state.tables);
  const selectedTableId = useStudioStore((state) => state.selectedTableId);
  const [creating, setCreating] = React.useState(false);
  const [compact, setCompact] = React.useState(false);
  const [sheetOpen, setSheetOpen] = React.useState(false);
  const [editorKey, setEditorKey] = React.useState(0);

  React.useEffect(() => {
    const query = window.matchMedia("(max-width: 1023px)");
    const apply = () => setCompact(query.matches);
    apply();
    query.addEventListener("change", apply);
    return () => query.removeEventListener("change", apply);
  }, []);

  React.useEffect(() => {
    function onNewTable() {
      setCreating(true);
      setSheetOpen(true);
      setEditorKey((key) => key + 1);
    }
    window.addEventListener("backend-studio:new-table", onNewTable);
    return () => window.removeEventListener("backend-studio:new-table", onNewTable);
  }, []);

  const startNew = React.useCallback(() => {
    setCreating(true);
    setEditorKey((key) => key + 1);
    if (compact) setSheetOpen(true);
  }, [compact]);

  const editExisting = React.useCallback(() => {
    setCreating(false);
    if (compact) setSheetOpen(true);
  }, [compact]);

  const relationCount = tables.reduce(
    (sum, table) => sum + table.columns.filter((column) => column.foreignKey).length,
    0,
  );
  const columnCount = tables.reduce((sum, table) => sum + table.columns.length, 0);

  const editor = (
    <TableEditor
      key={`${editorKey}-${creating ? "new" : selectedTableId ?? "none"}`}
      creating={creating}
      onCreated={() => {
        setCreating(false);
        setSheetOpen(false);
        setEditorKey((key) => key + 1);
      }}
      onCancelNew={() => {
        setCreating(false);
        setSheetOpen(false);
      }}
      onClose={compact ? () => setSheetOpen(false) : undefined}
    />
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <StudioHeader
        icon={<Workflow />}
        title={t.title}
        description={t.desc}
        meta={
          <div className="hidden items-center gap-1.5 lg:flex">
            <Badge variant="muted" className="gap-1 font-mono">
              <Rows3 className="size-3" />
              {fill(t.tables, { n: tables.length })}
            </Badge>
            <Badge variant="muted" className="gap-1 font-mono">
              {fill(t.columns, { n: columnCount })}
            </Badge>
            <Badge variant="primary" className="gap-1 font-mono">
              <GitBranch className="size-3" />
              {fill(t.fks, { n: relationCount })}
            </Badge>
          </div>
        }
        actions={
          <>
            <Button variant="outline" size="sm" onClick={startNew} className="gap-1.5">
              <Plus />
              {t.newTable}
            </Button>
            <Button
              size="sm"
              variant="soft"
              className="gap-1.5 lg:hidden"
              onClick={() => {
                setCreating(false);
                setSheetOpen(true);
              }}
              disabled={!selectedTableId}
            >
              {t.editSchema}
            </Button>
          </>
        }
      />

      {compact ? (
        <div className="relative min-h-0 flex-1">
          <ReactFlowProvider>
            <CanvasInner onEdit={editExisting} onNewTable={startNew} />
          </ReactFlowProvider>
          <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
            <SheetContent side="right" showClose={false} className="w-full sm:max-w-[560px]">
              <SheetTitle className="sr-only">Table schema editor</SheetTitle>
              <SheetDescription className="sr-only">
                Edit columns, validation, hashing, and foreign keys for the selected table.
              </SheetDescription>
              <div className="flex min-h-0 flex-1 flex-col pt-0">{editor}</div>
            </SheetContent>
          </Sheet>
        </div>
      ) : (
        <SplitPane
          initial={62}
          min={38}
          max={78}
          firstClassName="bg-surface-sunken/20"
          secondClassName="bg-background"
          dividerLabel="Resize schema editor"
          first={
            <ReactFlowProvider>
              <CanvasInner onEdit={editExisting} onNewTable={startNew} />
            </ReactFlowProvider>
          }
          second={editor}
        />
      )}
    </div>
  );
}
