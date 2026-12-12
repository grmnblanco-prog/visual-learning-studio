import { useEffect, useRef, useState } from 'react';
import rough from 'roughjs';
import {
  Download,
  GitBranch,
  Loader2,
  Maximize2,
  Network,
  Plus,
  Sparkles,
  Trash2,
  Workflow,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  MindMap,
  MindMapEdge,
  MindMapLayoutMode,
  MindMapNode,
  MindMapNodeRole,
  Project,
} from '../../types';
import { aiProvider } from '../../services/ai/GeminiAIProvider';
import {
  exportSvgElementToPng,
  exportSvgElementToSvg,
} from '../../services/export/exportService';
import {
  applyMindMapLayout,
  buildFlowchartFromKnowledge,
  createUid,
} from '../../utils/knowledgeHelpers';
import { WHITEBOARD_COLORS } from '../../utils/palettes';
import { wrapSvgTextLines } from '../../utils/visualLayout';
import { QualityAndGuidePanel } from '../../components/QualityAndGuidePanel';

interface MindMapEditorProps {
  project: Project;
  onUpdateMindMaps: (
    mindMaps: MindMap[],
    snapshotLabel?: string,
    aiLog?: Project['aiLogs'][0]
  ) => void;
}

const WHITEBOARD_INK_SWATCHES = [
  { label: 'Azul oscuro', hex: WHITEBOARD_COLORS.ink },
  { label: 'Verde', hex: WHITEBOARD_COLORS.green },
  { label: 'Naranja', hex: WHITEBOARD_COLORS.orange },
  { label: 'Amarillo', hex: WHITEBOARD_COLORS.yellow },
];

function normalizeWhiteboardInk(color: string): string {
  const lower = (color || '').toLowerCase();
  if (lower === '#2563eb' || lower === '#4f46e5' || lower === '#1d4ed8' || lower === '#0369a1') {
    return WHITEBOARD_COLORS.ink;
  }
  if (lower === '#059669' || lower === '#0d9488' || lower === '#0f766e') {
    return WHITEBOARD_COLORS.green;
  }
  if (lower === '#d97706' || lower === '#f59e0b') {
    return WHITEBOARD_COLORS.yellow;
  }
  if (lower === '#c2410c') {
    return WHITEBOARD_COLORS.orange;
  }
  return color || WHITEBOARD_COLORS.ink;
}

function getNodeGeometry(node: MindMapNode, mode: MindMapLayoutMode) {
  const role: MindMapNodeRole =
    node.nodeRole ??
    (mode === 'flujograma'
      ? node.level === 0
        ? 'inicio'
        : node.label.trim().startsWith('¿')
        ? 'decision'
        : 'proceso'
      : 'concepto');

  const isRoot = node.level === 0;
  const isBranch = node.level === 1;
  const maxChars = role === 'decision' ? 17 : isRoot ? 21 : 20;
  const labelLines = wrapSvgTextLines(node.label, maxChars, 2);

  if (mode === 'flujograma' && role === 'decision') {
    return { role, labelLines, w: 216, h: 104 };
  }
  if (mode === 'flujograma' && (role === 'inicio' || role === 'fin')) {
    return { role, labelLines, w: 214, h: 62 };
  }
  const w = isRoot ? 212 : isBranch ? 190 : 174;
  const h = isRoot
    ? labelLines.length > 1
      ? 70
      : 60
    : labelLines.length > 1
    ? 60
    : 50;
  return { role, labelLines, w, h };
}

function roundedRectPath(x: number, y: number, w: number, h: number, r = 12): string {
  const rad = Math.min(r, w / 2, h / 2);
  return [
    `M ${x + rad} ${y}`,
    `L ${x + w - rad} ${y}`,
    `Q ${x + w} ${y} ${x + w} ${y + rad}`,
    `L ${x + w} ${y + h - rad}`,
    `Q ${x + w} ${y + h} ${x + w - rad} ${y + h}`,
    `L ${x + rad} ${y + h}`,
    `Q ${x} ${y + h} ${x} ${y + h - rad}`,
    `L ${x} ${y + rad}`,
    `Q ${x} ${y} ${x + rad} ${y}`,
    'Z',
  ].join(' ');
}

function getFlowchartEdgeColor(edgeLabel: string, fallbackColor: string): string {
  const normalized = edgeLabel.trim().toLowerCase();
  if (normalized === 'sí' || normalized === 'si' || normalized.startsWith('sí')) {
    return WHITEBOARD_COLORS.green;
  }
  if (normalized === 'no' || normalized.includes('ajusta') || normalized.includes('reintent')) {
    return WHITEBOARD_COLORS.orange;
  }
  return fallbackColor;
}

export function MindMapEditor({ project, onUpdateMindMaps }: MindMapEditorProps) {
  const [selectedMapId, setSelectedMapId] = useState<string>(project.mindMaps[0]?.id ?? '');
  const activeMap =
    project.mindMaps.find((m) => m.id === selectedMapId) ?? project.mindMaps[0] ?? null;

  const [selectedNodeId, setSelectedNodeId] = useState<string>(
    activeMap?.nodes[0]?.id ?? ''
  );
  const selectedNode =
    activeMap?.nodes.find((n) => n.id === selectedNodeId) ?? null;

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [draggingNodeId, setDraggingNodeId] = useState<string | null>(null);
  const [panning, setPanning] = useState(false);
  const lastPointer = useRef({ x: 0, y: 0 });

  const [newEdgeTargetId, setNewEdgeTargetId] = useState('');
  const [newEdgeLabel, setNewEdgeLabel] = useState('conecta');
  const [generating, setGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const roughGroupRef = useRef<SVGGElement | null>(null);

  useEffect(() => {
    const svg = svgRef.current;
    const group = roughGroupRef.current;
    if (!svg || !group || !activeMap) return;

    while (group.firstChild) {
      group.removeChild(group.firstChild);
    }

    const rc = rough.svg(svg);
    const mode = activeMap.layoutMode;

    // Draw branches / connectors first
    activeMap.edges.forEach((edge, idx) => {
      const src = activeMap.nodes.find((n) => n.id === edge.sourceId);
      const dst = activeMap.nodes.find((n) => n.id === edge.targetId);
      if (!src || !dst) return;

      const srcGeom = getNodeGeometry(src, mode);
      const dstGeom = getNodeGeometry(dst, mode);

      const dx = dst.x - src.x;
      const dy = dst.y - src.y;
      const horizontalBias = Math.abs(dx) >= Math.abs(dy);

      let x1 = src.x;
      let y1 = src.y;
      let x2 = dst.x;
      let y2 = dst.y;

      if (mode !== 'radial') {
        if (horizontalBias) {
          x1 = src.x + (dx >= 0 ? srcGeom.w / 2 : -srcGeom.w / 2);
          x2 = dst.x + (dx >= 0 ? -dstGeom.w / 2 - 4 : dstGeom.w / 2 + 4);
        } else {
          y1 = src.y + (dy >= 0 ? srcGeom.h / 2 : -srcGeom.h / 2);
          y2 = dst.y + (dy >= 0 ? -dstGeom.h / 2 - 4 : dstGeom.h / 2 + 4);
        }
      }

      const midX = (x1 + x2) / 2;
      const midY = (y1 + y2) / 2;
      const curveOffset = mode === 'radial' ? 18 : 10;
      const ctrlX = horizontalBias ? midX : midX + curveOffset;
      const ctrlY = horizontalBias ? midY - curveOffset : midY;

      const rawBranchColor = normalizeWhiteboardInk(dst.level === 0 ? src.color : dst.color);
      const branchColor =
        mode === 'flujograma'
          ? getFlowchartEdgeColor(edge.label, rawBranchColor)
          : rawBranchColor;

      group.appendChild(
        rc.curve(
          [
            [x1, y1],
            [ctrlX, ctrlY],
            [x2, y2],
          ],
          {
            stroke: branchColor,
            strokeWidth: src.level === 0 ? 2.4 : 1.85,
            roughness: 0.95,
            bowing: 0.9,
            seed: idx + 50,
          }
        )
      );

      // Arrowhead for Conceptmap & Flowchart
      if (mode === 'jerarquico' || mode === 'flujograma') {
        const angle = Math.atan2(y2 - ctrlY, x2 - ctrlX);
        const headLen = 9;
        group.appendChild(
          rc.line(
            x2,
            y2,
            x2 - headLen * Math.cos(angle - Math.PI / 6),
            y2 - headLen * Math.sin(angle - Math.PI / 6),
            { stroke: branchColor, strokeWidth: 2, roughness: 0.35, seed: idx + 150 }
          )
        );
        group.appendChild(
          rc.line(
            x2,
            y2,
            x2 - headLen * Math.cos(angle + Math.PI / 6),
            y2 - headLen * Math.sin(angle + Math.PI / 6),
            { stroke: branchColor, strokeWidth: 2, roughness: 0.35, seed: idx + 180 }
          )
        );
      }
    });

    // Draw RoughJS hand-drawn node shapes
    activeMap.nodes.forEach((node, idx) => {
      const { role, w, h } = getNodeGeometry(node, mode);
      const x = node.x - w / 2;
      const y = node.y - h / 2;
      const inkColor = normalizeWhiteboardInk(node.color);
      const isSelected = node.id === selectedNodeId;
      const isRoot = node.level === 0;

      if (mode === 'flujograma' && role === 'decision') {
        const pts: [number, number][] = [
          [node.x, y],
          [x + w, node.y],
          [node.x, y + h],
          [x, node.y],
        ];
        group.appendChild(
          rc.polygon(pts, {
            stroke: isSelected ? WHITEBOARD_COLORS.inkStrong : WHITEBOARD_COLORS.orange,
            strokeWidth: isSelected ? 2.8 : 2,
            fill: WHITEBOARD_COLORS.orangeTint,
            fillStyle: 'solid',
            roughness: 1.0,
            seed: idx + 300,
          })
        );
      } else if (mode === 'flujograma' && (role === 'inicio' || role === 'fin')) {
        const fillTint =
          role === 'fin' ? WHITEBOARD_COLORS.greenTint : WHITEBOARD_COLORS.blueTint;
        const strokeCol =
          role === 'fin' ? WHITEBOARD_COLORS.green : WHITEBOARD_COLORS.ink;
        group.appendChild(
          rc.path(roundedRectPath(x, y, w, h, h / 2), {
            stroke: isSelected ? WHITEBOARD_COLORS.inkStrong : strokeCol,
            strokeWidth: isSelected ? 2.8 : 2.1,
            fill: fillTint,
            fillStyle: 'solid',
            roughness: 0.95,
            seed: idx + 300,
          })
        );
      } else if (mode === 'radial' && isRoot) {
        group.appendChild(
          rc.ellipse(node.x, node.y, w + 12, h + 14, {
            stroke: isSelected ? WHITEBOARD_COLORS.inkStrong : WHITEBOARD_COLORS.ink,
            strokeWidth: isSelected ? 3 : 2.3,
            fill: WHITEBOARD_COLORS.yellowHighlight,
            fillStyle: 'solid',
            roughness: 1.1,
            seed: idx + 300,
          })
        );
      } else {
        const radius = mode === 'radial' ? 18 : 10;
        group.appendChild(
          rc.path(roundedRectPath(x, y, w, h, radius), {
            stroke: isSelected ? WHITEBOARD_COLORS.inkStrong : inkColor,
            strokeWidth: isSelected ? 2.8 : isRoot ? 2.3 : 1.75,
            fill: isRoot ? WHITEBOARD_COLORS.blueTint : '#FFFFFF',
            fillStyle: 'solid',
            roughness: 1.05,
            bowing: 0.85,
            seed: idx + 300,
          })
        );
        if (isRoot && mode === 'jerarquico') {
          group.appendChild(
            rc.line(x + 18, y + h - 8, x + w - 18, y + h - 8, {
              stroke: WHITEBOARD_COLORS.ink,
              strokeWidth: 2,
              roughness: 0.8,
              seed: idx + 450,
            })
          );
        } else if (!isRoot) {
          group.appendChild(
            rc.line(x + 16, y + h - 7, x + w - 16, y + h - 7, {
              stroke: inkColor,
              strokeWidth: 1.6,
              roughness: 0.85,
              seed: idx + 450,
            })
          );
        }
      }
    });
  }, [activeMap, selectedNodeId]);

  const updateActiveMap = (updater: (m: MindMap) => MindMap, snapshotLabel?: string) => {
    if (!activeMap) return;
    const next = project.mindMaps.map((m) =>
      m.id === activeMap.id
        ? { ...updater(m), updatedAt: new Date().toISOString() }
        : m
    );
    onUpdateMindMaps(next, snapshotLabel);
  };

  const handleGenerate = async (requestedMode?: MindMapLayoutMode) => {
    if (!project.knowledge) {
      setErrorMsg('Extrae conocimiento primero para generar un diagrama.');
      return;
    }
    const modeToBuild = requestedMode ?? activeMap?.layoutMode ?? 'radial';
    setErrorMsg(null);
    setGenerating(true);
    try {
      const result = await aiProvider.generateVisualSynthesis(
        'mindmap',
        project.knowledge,
        { layoutMode: modeToBuild },
        aiProvider.buildConfigFromProject(project)
      );
      const generated = result.data as MindMap;
      onUpdateMindMaps(
        [...project.mindMaps, generated],
        `Diagrama Whiteboard generado: ${generated.title}`,
        result.log
      );
      setSelectedMapId(generated.id);
      setSelectedNodeId(generated.nodes[0]?.id ?? '');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error generando diagrama.');
    } finally {
      setGenerating(false);
    }
  };

  const handleCreateFlowchartLocal = () => {
    if (!project.knowledge) {
      setErrorMsg('Extrae conocimiento primero para derivar el flujograma.');
      return;
    }
    const flowchart = buildFlowchartFromKnowledge(
      project.knowledge,
      project.id,
      project.name
    );
    onUpdateMindMaps(
      [...project.mindMaps, flowchart],
      `Flujograma Whiteboard creado: ${flowchart.title}`
    );
    setSelectedMapId(flowchart.id);
    setSelectedNodeId(flowchart.nodes[0]?.id ?? '');
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const handleAutoLayout = (mode: MindMapLayoutMode) => {
    if (!activeMap) return;
    const positioned = applyMindMapLayout(activeMap.nodes, activeMap.edges, mode);
    updateActiveMap((m) => ({ ...m, layoutMode: mode, nodes: positioned }));
  };

  const handleAddNode = () => {
    if (!activeMap) return;
    const parent = selectedNode ?? activeMap.nodes[0];
    const isFlow = activeMap.layoutMode === 'flujograma';
    const newNode: MindMapNode = {
      id: createUid('mmn'),
      label: isFlow ? 'Nuevo paso' : 'Nuevo concepto',
      notes: '',
      x: (parent?.x ?? 520) + 165,
      y: (parent?.y ?? 340) + 60,
      color: parent ? normalizeWhiteboardInk(parent.color) : WHITEBOARD_COLORS.ink,
      group: parent?.group ?? 'General',
      level: parent?.level === 0 ? 1 : 2,
      nodeRole: isFlow ? 'proceso' : 'concepto',
      citationIds: [],
      isManuallyEdited: true,
    };
    const newEdges: MindMapEdge[] = parent
      ? [
          ...activeMap.edges,
          {
            id: createUid('mme'),
            sourceId: parent.id,
            targetId: newNode.id,
            label: isFlow ? 'avanza' : 'conecta',
          },
        ]
      : activeMap.edges;

    updateActiveMap((m) => ({
      ...m,
      nodes: [...m.nodes, newNode],
      edges: newEdges,
    }));
    setSelectedNodeId(newNode.id);
  };

  const handleDeleteNode = (nodeId: string) => {
    if (!activeMap || activeMap.nodes.length <= 1) return;
    updateActiveMap((m) => ({
      ...m,
      nodes: m.nodes.filter((n) => n.id !== nodeId),
      edges: m.edges.filter((e) => e.sourceId !== nodeId && e.targetId !== nodeId),
    }));
    if (selectedNodeId === nodeId) {
      setSelectedNodeId(activeMap.nodes.find((n) => n.id !== nodeId)?.id ?? '');
    }
  };

  const handleAddEdge = () => {
    if (!activeMap || !selectedNode || !newEdgeTargetId || newEdgeTargetId === selectedNode.id) return;
    const exists = activeMap.edges.some(
      (e) => e.sourceId === selectedNode.id && e.targetId === newEdgeTargetId
    );
    if (exists) return;
    updateActiveMap((m) => ({
      ...m,
      edges: [
        ...m.edges,
        {
          id: createUid('mme'),
          sourceId: selectedNode.id,
          targetId: newEdgeTargetId,
          label: newEdgeLabel.trim() || 'conecta',
          isManuallyEdited: true,
        },
      ],
    }));
  };

  const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.target === e.currentTarget) {
      setPanning(true);
      lastPointer.current = { x: e.clientX, y: e.clientY };
    }
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const dx = e.clientX - lastPointer.current.x;
    const dy = e.clientY - lastPointer.current.y;
    lastPointer.current = { x: e.clientX, y: e.clientY };

    if (draggingNodeId && activeMap) {
      updateActiveMap((m) => ({
        ...m,
        nodes: m.nodes.map((n) =>
          n.id === draggingNodeId
            ? {
                ...n,
                x: Math.round(n.x + dx / zoom),
                y: Math.round(n.y + dy / zoom),
                isManuallyEdited: true,
              }
            : n
        ),
      }));
    } else if (panning) {
      setPan((p) => ({ x: p.x + dx, y: p.y + dy }));
    }
  };

  const handleSvgPointerUp = () => {
    setDraggingNodeId(null);
    setPanning(false);
  };

  const modeSubtitle =
    activeMap?.layoutMode === 'flujograma'
      ? 'WHITEBOARD LEARNING · FLUJOGRAMA DE PROCESOS Y DECISIONES'
      : activeMap?.layoutMode === 'jerarquico'
      ? 'WHITEBOARD LEARNING · MAPA CONCEPTUAL Y CONECTORES'
      : 'WHITEBOARD LEARNING · MAPA MENTAL CONECTADO A MANO';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
            Mapas Mentales, Conceptuales y Flujogramas
          </h2>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
            Pizarra blanca interactiva con trazos a mano: alterna entre Mapa Mental, Mapa Conceptual y Flujograma.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {project.mindMaps.length > 0 && (
            <select
              aria-label="Seleccionar mapa mental"
              value={activeMap?.id ?? ''}
              onChange={(e) => {
                setSelectedMapId(e.target.value);
                const found = project.mindMaps.find((m) => m.id === e.target.value);
                setSelectedNodeId(found?.nodes[0]?.id ?? '');
              }}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {project.mindMaps.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.title} ({m.layoutMode === 'flujograma' ? 'Flujograma' : m.layoutMode === 'jerarquico' ? 'Conceptual' : 'Mental'})
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            disabled={!project.knowledge}
            onClick={handleCreateFlowchartLocal}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#1E3A5F] hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 cursor-pointer whitespace-nowrap"
          >
            <Workflow className="h-3.5 w-3.5" />
            Crear flujograma
          </button>
          <button
            type="button"
            disabled={generating || !project.knowledge}
            onClick={() => void handleGenerate()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#152a45] disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            {generating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            Generar con IA
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      {!activeMap ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
          Aún no hay diagramas en este proyecto.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          {/* Canvas & Controls */}
          <div className="xl:col-span-8 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleAddNode}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Nodo
                </button>
                <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => handleAutoLayout('radial')}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      activeMap.layoutMode === 'radial'
                        ? 'bg-white text-[#1E3A5F] shadow-xs dark:bg-slate-900 dark:text-slate-100'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <GitBranch className="h-3.5 w-3.5" />
                    Mapa Mental
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAutoLayout('jerarquico')}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      activeMap.layoutMode === 'jerarquico'
                        ? 'bg-white text-[#1E3A5F] shadow-xs dark:bg-slate-900 dark:text-slate-100'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Network className="h-3.5 w-3.5" />
                    Conceptual
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAutoLayout('flujograma')}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      activeMap.layoutMode === 'flujograma'
                        ? 'bg-white text-[#1E3A5F] shadow-xs dark:bg-slate-900 dark:text-slate-100'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Workflow className="h-3.5 w-3.5" />
                    Flujograma
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label="Alejar zoom"
                  onClick={() => setZoom((z) => Math.max(0.45, Number((z - 0.15).toFixed(2))))}
                  className="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </button>
                <span className="font-mono-tabular w-12 text-center text-xs text-slate-600 dark:text-slate-300">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  aria-label="Acercar zoom"
                  onClick={() => setZoom((z) => Math.min(2, Number((z + 0.15).toFixed(2))))}
                  className="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Restablecer vista"
                  onClick={() => {
                    setZoom(1);
                    setPan({ x: 0, y: 0 });
                  }}
                  className="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() =>
                    svgRef.current &&
                    exportSvgElementToSvg(
                      svgRef.current,
                      `${activeMap.title.toLowerCase().replace(/\s+/g, '-')}.svg`
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  SVG
                </button>
                <button
                  type="button"
                  onClick={() =>
                    svgRef.current &&
                    void exportSvgElementToPng(
                      svgRef.current,
                      `${activeMap.title.toLowerCase().replace(/\s+/g, '-')}.png`,
                      1220,
                      790
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-md bg-[#1E3A5F] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#152a45] cursor-pointer whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  PNG
                </button>
              </div>
            </div>

            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800">
              <svg
                ref={svgRef}
                data-testid="mindmap-svg-canvas"
                viewBox="-80 -50 1220 790"
                className="aspect-[1220/790] max-h-[560px] w-full select-none touch-none cursor-grab active:cursor-grabbing bg-white"
                onPointerDown={handleSvgPointerDown}
                onPointerMove={handleSvgPointerMove}
                onPointerUp={handleSvgPointerUp}
                onPointerLeave={handleSvgPointerUp}
              >
                <rect x="-80" y="-50" width="1220" height="790" fill="#FFFFFF" />

                {/* Subtle Whiteboard top bar & registration ticks */}
                <g stroke="#CBD5E1" strokeWidth="1.2" opacity="0.6">
                  <line x1="-58" y1="-28" x2="-42" y2="-28" />
                  <line x1="-58" y1="-28" x2="-58" y2="-12" />
                  <line x1="1118" y1="-28" x2="1102" y2="-28" />
                  <line x1="1118" y1="-28" x2="1118" y2="-12" />
                </g>

                <text
                  x="-40"
                  y="-18"
                  fontSize="10.5"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                  fill={WHITEBOARD_COLORS.muted}
                  letterSpacing="0.8"
                >
                  {modeSubtitle}
                </text>
                <path
                  d="M -42 -8 Q 180 -13 380 -7 L 376 16 Q 180 20 -44 15 Z"
                  fill={WHITEBOARD_COLORS.yellowHighlight}
                  opacity="0.85"
                />
                <text
                  x="-38"
                  y="11"
                  fontSize="21"
                  fontWeight="700"
                  fontFamily="Caveat, Plus Jakarta Sans, cursive"
                  fill={WHITEBOARD_COLORS.ink}
                >
                  {activeMap.title}
                </text>

                <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
                  {/* RoughJS hand-drawn branches & node outlines */}
                  <g ref={roughGroupRef} />

                  {/* Handwritten edge / connector labels */}
                  {activeMap.edges.map((edge) => {
                    const src = activeMap.nodes.find((n) => n.id === edge.sourceId);
                    const dst = activeMap.nodes.find((n) => n.id === edge.targetId);
                    if (!src || !dst) return null;

                    const dx = dst.x - src.x;
                    const dy = dst.y - src.y;
                    const horizontalBias = Math.abs(dx) >= Math.abs(dy);
                    const mx = (src.x + dst.x) / 2;
                    const my = (src.y + dst.y) / 2 - (horizontalBias ? 10 : 0);
                    const edgeLabel = edge.label.slice(0, 18);
                    if (!edgeLabel) return null;

                    const labelColor =
                      activeMap.layoutMode === 'flujograma'
                        ? getFlowchartEdgeColor(edgeLabel, WHITEBOARD_COLORS.ink)
                        : WHITEBOARD_COLORS.ink;
                    const tagW = Math.max(46, edgeLabel.length * 6.5 + 14);

                    return (
                      <g key={edge.id} transform={`translate(${mx}, ${my})`}>
                        <rect
                          x={-tagW / 2}
                          y="-9"
                          width={tagW}
                          height="17"
                          rx="3"
                          fill="#FFFFFF"
                          opacity="0.94"
                        />
                        <text
                          x="0"
                          y="3"
                          textAnchor="middle"
                          fontSize="12.5"
                          fontWeight="700"
                          fontFamily="Caveat, DM Sans, cursive"
                          fill={labelColor}
                        >
                          {edgeLabel}
                        </text>
                      </g>
                    );
                  })}

                  {/* Node labels & interactive pointer handles */}
                  {activeMap.nodes.map((node) => {
                    const { role, labelLines, w, h } = getNodeGeometry(node, activeMap.layoutMode);
                    const isRoot = node.level === 0;
                    const isBranch = node.level === 1;
                    const startY = h / 2 - ((labelLines.length - 1) * 15) / 2 + 4;
                    const inkColor = normalizeWhiteboardInk(node.color);

                    return (
                      <g
                        key={node.id}
                        transform={`translate(${node.x - w / 2}, ${node.y - h / 2})`}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          setSelectedNodeId(node.id);
                          setDraggingNodeId(node.id);
                          lastPointer.current = { x: e.clientX, y: e.clientY };
                        }}
                        className="cursor-pointer"
                      >
                        {/* Invisible hit area matching node bounds */}
                        <rect width={w} height={h} fill="transparent" />

                        {node.notes && !isRoot && role !== 'decision' && (
                          <circle
                            cx={w - 13}
                            cy="13"
                            r="3"
                            fill={inkColor}
                            opacity="0.75"
                          />
                        )}
                        <text
                          x={w / 2}
                          y={startY}
                          textAnchor="middle"
                          fontSize={isRoot ? '14.5' : isBranch ? '13' : '12.2'}
                          fontWeight={isRoot ? '700' : '600'}
                          fontFamily="'DM Sans', 'Plus Jakarta Sans', sans-serif"
                          wordSpacing="1"
                          fill={WHITEBOARD_COLORS.inkStrong}
                        >
                          {labelLines.map((line, i) => (
                            <tspan key={i} x={w / 2} dy={i === 0 ? 0 : 16}>
                              {line}
                            </tspan>
                          ))}
                        </text>
                      </g>
                    );
                  })}
                </g>
              </svg>
            </div>

            <QualityAndGuidePanel
              target={{ kind: 'mindmap', data: activeMap }}
              knowledge={project.knowledge}
              kindLabel={
                activeMap.layoutMode === 'flujograma'
                  ? 'Flujograma de procesos y decisiones'
                  : activeMap.layoutMode === 'jerarquico'
                  ? 'Mapa conceptual Whiteboard'
                  : 'Mapa mental Whiteboard'
              }
              title={activeMap.title}
              styleOrStructure={`Disposición ${activeMap.layoutMode}`}
              keyIdeas={activeMap.nodes.slice(0, 5).map((n) => n.label)}
              targetAudience={project.targetAudience}
            />
          </div>

          {/* Node Inspector */}
          <div className="xl:col-span-4 space-y-4 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Propiedades del nodo
            </h3>

            {!selectedNode ? (
              <p className="text-xs text-slate-500">Haz clic en un nodo de la pizarra para editarlo.</p>
            ) : (
              <div className="space-y-3">
                <div>
                  <label htmlFor="mm-node-label" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Etiqueta
                  </label>
                  <input
                    id="mm-node-label"
                    type="text"
                    value={selectedNode.label}
                    onChange={(e) =>
                      updateActiveMap((m) => ({
                        ...m,
                        nodes: m.nodes.map((n) =>
                          n.id === selectedNode.id
                            ? { ...n, label: e.target.value, isManuallyEdited: true }
                            : n
                        ),
                      }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label htmlFor="mm-node-role" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Forma / rol en pizarra
                  </label>
                  <select
                    id="mm-node-role"
                    value={selectedNode.nodeRole ?? 'concepto'}
                    onChange={(e) =>
                      updateActiveMap((m) => ({
                        ...m,
                        nodes: m.nodes.map((n) =>
                          n.id === selectedNode.id
                            ? { ...n, nodeRole: e.target.value as MindMapNodeRole, isManuallyEdited: true }
                            : n
                        ),
                      }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    <option value="concepto">Concepto / Idea</option>
                    <option value="inicio">Inicio de flujo (Óvalo azul)</option>
                    <option value="proceso">Paso / Proceso (Caja trazada)</option>
                    <option value="decision">Decisión (Rombo naranja)</option>
                    <option value="fin">Cierre / Resultado (Óvalo verde)</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="mm-node-notes" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Notas didácticas
                  </label>
                  <textarea
                    id="mm-node-notes"
                    rows={2}
                    value={selectedNode.notes ?? ''}
                    onChange={(e) =>
                      updateActiveMap((m) => ({
                        ...m,
                        nodes: m.nodes.map((n) =>
                          n.id === selectedNode.id
                            ? { ...n, notes: e.target.value, isManuallyEdited: true }
                            : n
                        ),
                      }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="mm-node-group" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Agrupación
                    </label>
                    <input
                      id="mm-node-group"
                      type="text"
                      value={selectedNode.group}
                      onChange={(e) =>
                        updateActiveMap((m) => ({
                          ...m,
                          nodes: m.nodes.map((n) =>
                            n.id === selectedNode.id ? { ...n, group: e.target.value } : n
                          ),
                        }))
                      }
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <span className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Marcador Whiteboard
                    </span>
                    <div className="mt-1.5 flex items-center gap-1.5">
                      {WHITEBOARD_INK_SWATCHES.map((sw) => (
                        <button
                          key={sw.hex}
                          type="button"
                          title={sw.label}
                          aria-label={`Color ${sw.label}`}
                          onClick={() =>
                            updateActiveMap((m) => ({
                              ...m,
                              nodes: m.nodes.map((n) =>
                                n.id === selectedNode.id ? { ...n, color: sw.hex } : n
                              ),
                            }))
                          }
                          style={{ backgroundColor: sw.hex }}
                          className={`h-6 w-6 rounded-md cursor-pointer border ${
                            normalizeWhiteboardInk(selectedNode.color) === sw.hex
                              ? 'ring-2 ring-offset-1 ring-slate-900 border-white'
                              : 'border-slate-300'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                </div>

                {/* Add edge */}
                <div className="border-t border-slate-200 pt-3 dark:border-slate-800 space-y-2">
                  <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                    Conectar desde &ldquo;{selectedNode.label}&rdquo;
                  </div>
                  <select
                    aria-label="Nodo destino para nueva conexión"
                    value={newEdgeTargetId}
                    onChange={(e) => setNewEdgeTargetId(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    <option value="">Selecciona nodo destino...</option>
                    {activeMap.nodes
                      .filter((n) => n.id !== selectedNode.id)
                      .map((n) => (
                        <option key={n.id} value={n.id}>
                          {n.label}
                        </option>
                      ))}
                  </select>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newEdgeLabel}
                      onChange={(e) => setNewEdgeLabel(e.target.value)}
                      placeholder="Conector (ej. Sí, No, genera)"
                      aria-label="Etiqueta de relación"
                      className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={handleAddEdge}
                      className="rounded-lg bg-[#1E3A5F] px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                    >
                      Enlazar
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Usa verbos precisos en mapas conceptuales o &ldquo;Sí&rdquo; / &ldquo;No&rdquo; en flujogramas.
                  </p>
                </div>

                {activeMap.nodes.length > 1 && (
                  <button
                    type="button"
                    onClick={() => handleDeleteNode(selectedNode.id)}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Eliminar nodo
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
