import {
  ApprovalState,
  KnowledgeGraph,
  MindMapEdge,
  MindMapNode,
  Project,
} from '../types';

export interface KnowledgeStats {
  totalItems: number;
  approvedItems: number;
  pendingItems: number;
  reviewItems: number;
  sourceBackedCount: number;
  inferredCount: number;
}

export function countKnowledgeStats(kg: KnowledgeGraph | null): KnowledgeStats {
  if (!kg) {
    return {
      totalItems: 0,
      approvedItems: 0,
      pendingItems: 0,
      reviewItems: 0,
      sourceBackedCount: 0,
      inferredCount: 0,
    };
  }

  const approvalList: ApprovalState[] = [
    ...kg.learningObjectives.map((o) => o.approval),
    ...kg.concepts.map((c) => c.approval),
    ...kg.definitions.map((d) => d.approval),
    ...kg.claims.map((c) => c.approval),
    ...kg.examples.map((e) => e.approval),
    ...kg.procedures.map((p) => p.approval),
    ...kg.relationships.map((r) => r.approval),
    ...kg.glossary.map((g) => g.approval),
    ...kg.openQuestions.map((q) => q.approval),
    ...kg.contradictions.map((c) => c.approval),
  ];

  const origins = [
    ...kg.concepts.map((c) => c.origin),
    ...kg.definitions.map((d) => d.origin),
    ...kg.claims.map((c) => c.origin),
    ...kg.examples.map((e) => e.origin),
    ...kg.procedures.map((p) => p.origin),
    ...kg.relationships.map((r) => r.origin),
    ...kg.glossary.map((g) => g.origin),
    ...kg.openQuestions.map((q) => q.origin),
  ];

  return {
    totalItems: approvalList.length,
    approvedItems: approvalList.filter((s) => s === 'aprobado').length,
    pendingItems: approvalList.filter((s) => s === 'pendiente').length,
    reviewItems: approvalList.filter((s) => s === 'revisar').length,
    sourceBackedCount: origins.filter((o) => o === 'fuente').length,
    inferredCount: origins.filter((o) => o === 'inferencia_ia').length,
  };
}

export function countProjectProductions(project: Project): number {
  return (
    project.carousels.length +
    project.mindMaps.length +
    project.sketchnotes.length +
    project.infographics.length +
    project.presentations.length +
    project.storyboards.length +
    project.manuals.length +
    project.assessments.length +
    (project.criticalAnalyses?.length ?? 0)
  );
}

export function normalizeProject(project: Project): Project {
  return {
    ...project,
    sources: Array.isArray(project.sources) ? project.sources : [],
    carousels: Array.isArray(project.carousels) ? project.carousels : [],
    mindMaps: Array.isArray(project.mindMaps) ? project.mindMaps : [],
    sketchnotes: Array.isArray(project.sketchnotes) ? project.sketchnotes : [],
    infographics: Array.isArray(project.infographics) ? project.infographics : [],
    presentations: Array.isArray(project.presentations) ? project.presentations : [],
    storyboards: Array.isArray(project.storyboards) ? project.storyboards : [],
    manuals: Array.isArray(project.manuals) ? project.manuals : [],
    assessments: Array.isArray(project.assessments) ? project.assessments : [],
    criticalAnalyses: Array.isArray(project.criticalAnalyses) ? project.criticalAnalyses : [],
    versions: Array.isArray(project.versions) ? project.versions : [],
    aiLogs: Array.isArray(project.aiLogs) ? project.aiLogs : [],
  };
}

/**
 * Golden Rule: Preserves any item marked `isManuallyEdited === true` unless
 * `preserveManualEdits` is explicitly false.
 */
export function mergePartialRegeneration<
  T extends { id: string; isManuallyEdited?: boolean }
>(existing: T[], incoming: T[], preserveManualEdits: boolean): T[] {
  if (!preserveManualEdits) {
    return incoming;
  }

  const existingById = new Map(existing.map((item) => [item.id, item]));
  const incomingById = new Map(incoming.map((item) => [item.id, item]));

  const merged: T[] = existing.map((item) => {
    if (item.isManuallyEdited) {
      return item;
    }
    return incomingById.get(item.id) ?? item;
  });

  for (const item of incoming) {
    if (!existingById.has(item.id)) {
      merged.push(item);
    }
  }

  return merged;
}

export function applyMindMapLayout(
  nodes: MindMapNode[],
  edges: MindMapEdge[],
  mode: 'radial' | 'jerarquico' | 'flujograma'
): MindMapNode[] {
  if (nodes.length === 0) return [];

  const root = nodes.find((n) => n.level === 0) ?? nodes[0];
  const childrenMap = new Map<string, MindMapNode[]>();
  const assigned = new Set<string>([root.id]);

  edges.forEach((edge) => {
    const child = nodes.find((n) => n.id === edge.targetId);
    if (child && !assigned.has(child.id)) {
      const arr = childrenMap.get(edge.sourceId) ?? [];
      arr.push(child);
      childrenMap.set(edge.sourceId, arr);
      assigned.add(child.id);
    }
  });

  // Any disconnected nodes attach under root
  const orphans = nodes.filter((n) => !assigned.has(n.id));
  if (orphans.length > 0) {
    const rootChildren = childrenMap.get(root.id) ?? [];
    childrenMap.set(root.id, [...rootChildren, ...orphans]);
  }

  const positions = new Map<string, { x: number; y: number }>();

  if (mode === 'radial') {
    const centerX = 520;
    const centerY = 340;
    positions.set(root.id, { x: centerX, y: centerY });

    const level1 = childrenMap.get(root.id) ?? [];
    const l1Radius = 265;
    level1.forEach((n1, idx) => {
      const angle = (idx / Math.max(level1.length, 1)) * Math.PI * 2 - Math.PI / 2;
      const x1 = Math.round(centerX + Math.cos(angle) * l1Radius);
      const y1 = Math.round(centerY + Math.sin(angle) * l1Radius);
      positions.set(n1.id, { x: x1, y: y1 });

      const level2 = childrenMap.get(n1.id) ?? [];
      const l2Spread = Math.min(0.9, Math.PI / Math.max(level1.length, 2));
      level2.forEach((n2, j) => {
        const offset =
          level2.length === 1
            ? 0
            : ((j / (level2.length - 1)) - 0.5) * l2Spread * 2;
        const a2 = angle + offset;
        const x2 = Math.round(x1 + Math.cos(a2) * 200);
        const y2 = Math.round(y1 + Math.sin(a2) * 165);
        positions.set(n2.id, { x: x2, y: y2 });
      });
    });
  } else if (mode === 'flujograma') {
    // Left-to-right / serpentine flowchart layout with branching support for decisions
    const ordered: MindMapNode[] = [];
    const visited = new Set<string>();
    const queue: Array<{ node: MindMapNode; col: number; lane: number }> = [
      { node: root, col: 0, lane: 0 },
    ];
    const gridSlots = new Map<string, { col: number; lane: number }>();

    while (queue.length > 0) {
      const current = queue.shift()!;
      if (visited.has(current.node.id)) continue;
      visited.add(current.node.id);
      ordered.push(current.node);
      gridSlots.set(current.node.id, { col: current.col, lane: current.lane });

      const children = childrenMap.get(current.node.id) ?? [];
      children.forEach((child, idx) => {
        if (!visited.has(child.id)) {
          const nextCol = current.col + 1;
          const nextLane =
            children.length === 1 ? current.lane : current.lane + (idx === 0 ? 0 : idx);
          queue.push({ node: child, col: nextCol, lane: nextLane });
        }
      });
    }

    nodes.forEach((n) => {
      if (!visited.has(n.id)) {
        ordered.push(n);
        gridSlots.set(n.id, { col: Math.min(3, ordered.length - 1), lane: 1 });
      }
    });

    const maxCols = 4;
    ordered.forEach((n, idx) => {
      const slot = gridSlots.get(n.id) ?? { col: idx % maxCols, lane: Math.floor(idx / maxCols) };
      const wrappedRow = Math.floor(slot.col / maxCols);
      const colInRow = slot.col % maxCols;
      const effectiveCol = wrappedRow % 2 === 1 ? maxCols - 1 - colInRow : colInRow;
      const laneOffset = slot.lane * 195 + wrappedRow * 210;
      const x = 110 + effectiveCol * 270;
      const y = Math.min(590, 155 + laneOffset);
      positions.set(n.id, { x, y });
    });
  } else {
    // Hierarchical top-down layout
    const level1 = childrenMap.get(root.id) ?? [];
    const totalWidth = Math.max(820, level1.length * 240);
    const startX = 120;
    positions.set(root.id, { x: startX + totalWidth / 2, y: 90 });

    level1.forEach((n1, idx) => {
      const colWidth = totalWidth / Math.max(level1.length, 1);
      const x1 = Math.round(startX + colWidth * idx + colWidth / 2);
      const y1 = 250;
      positions.set(n1.id, { x: x1, y: y1 });

      const level2 = childrenMap.get(n1.id) ?? [];
      level2.forEach((n2, j) => {
        const spread = 150;
        const offsetX =
          level2.length === 1 ? 0 : (j - (level2.length - 1) / 2) * spread;
        positions.set(n2.id, {
          x: Math.round(x1 + offsetX),
          y: 420 + (j % 2) * 55,
        });
      });
    });
  }

  return nodes.map((node) => {
    const pos = positions.get(node.id);
    if (!pos) return node;
    return { ...node, x: pos.x, y: pos.y };
  });
}

export function buildFlowchartFromKnowledge(
  knowledge: KnowledgeGraph,
  projectId: string,
  projectName: string
): {
  id: string;
  projectId: string;
  title: string;
  layoutMode: 'flujograma';
  nodes: MindMapNode[];
  edges: MindMapEdge[];
  approval: ApprovalState;
  updatedAt: string;
} {
  const proc = knowledge.procedures[0];
  const rawNodes: MindMapNode[] = [];
  const rawEdges: MindMapEdge[] = [];

  if (proc && proc.steps.length > 0) {
    const startId = createUid('fc-n');
    rawNodes.push({
      id: startId,
      label: `Inicio: ${proc.title.slice(0, 26)}`,
      notes: proc.goal,
      x: 110,
      y: 160,
      color: '#1E3A5F',
      group: 'Inicio',
      level: 0,
      nodeRole: 'inicio',
      citationIds: [],
    });

    let prevId = startId;
    const steps = proc.steps.slice(0, 4);
    steps.forEach((st, idx) => {
      const stepId = createUid('fc-n');
      const isDecision = idx === 1 && steps.length >= 3;
      rawNodes.push({
        id: stepId,
        label: isDecision ? `¿Cumple: ${st.title.slice(0, 20)}?` : st.title,
        notes: st.instruction,
        x: 110 + (idx + 1) * 250,
        y: 160,
        color: isDecision ? '#EA580C' : '#1E3A5F',
        group: isDecision ? 'Decisión' : 'Proceso',
        level: 1,
        nodeRole: isDecision ? 'decision' : 'proceso',
        citationIds: [],
      });
      rawEdges.push({
        id: createUid('fc-e'),
        sourceId: prevId,
        targetId: stepId,
        label: prevId === startId ? 'inicia' : isDecision ? 'evalúa' : 'Sí / avanza',
      });

      if (isDecision) {
        const altId = createUid('fc-n');
        rawNodes.push({
          id: altId,
          label: 'Ajustar y reintentar',
          notes: st.tip || 'Corrige errores antes de avanzar al siguiente bloque.',
          x: 110 + (idx + 1) * 250,
          y: 360,
          color: '#EA580C',
          group: 'Ajuste',
          level: 2,
          nodeRole: 'proceso',
          citationIds: [],
        });
        rawEdges.push({
          id: createUid('fc-e'),
          sourceId: stepId,
          targetId: altId,
          label: 'No',
        });
      }

      prevId = stepId;
    });

    const endId = createUid('fc-n');
    rawNodes.push({
      id: endId,
      label: 'Consolidación final',
      notes: 'Cierre verificable del flujo.',
      x: 860,
      y: 360,
      color: '#15803D',
      group: 'Cierre',
      level: 2,
      nodeRole: 'fin',
      citationIds: [],
    });
    rawEdges.push({
      id: createUid('fc-e'),
      sourceId: prevId,
      targetId: endId,
      label: 'completa',
    });
  } else {
    const seq = knowledge.learningSequence.slice(0, 4);
    const items = seq.length >= 2 ? seq : knowledge.concepts.slice(0, 4).map((c) => c.name);
    const safeItems = items.length > 0 ? items : ['Explorar fuente', 'Sintetizar', 'Aplicar'];

    safeItems.forEach((label, idx) => {
      const id = createUid('fc-n');
      const role: MindMapNode['nodeRole'] =
        idx === 0
          ? 'inicio'
          : idx === safeItems.length - 1
          ? 'fin'
          : idx === 1 && safeItems.length >= 3
          ? 'decision'
          : 'proceso';
      rawNodes.push({
        id,
        label: role === 'decision' ? `¿Domina ${label.slice(0, 18)}?` : label,
        notes: knowledge.concepts[idx]?.summary ?? '',
        x: 120 + idx * 250,
        y: 160,
        color: role === 'decision' ? '#EA580C' : role === 'fin' ? '#15803D' : '#1E3A5F',
        group: role === 'decision' ? 'Decisión' : 'Flujo',
        level: idx === 0 ? 0 : idx === safeItems.length - 1 ? 2 : 1,
        nodeRole: role,
        citationIds: [],
      });
      if (idx > 0) {
        rawEdges.push({
          id: createUid('fc-e'),
          sourceId: rawNodes[idx - 1].id,
          targetId: id,
          label: rawNodes[idx - 1].nodeRole === 'decision' ? 'Sí' : 'sigue',
        });
      }
    });
  }

  return {
    id: createUid('mm'),
    projectId,
    title: `Flujograma: ${proc?.title || projectName}`,
    layoutMode: 'flujograma',
    nodes: applyMindMapLayout(rawNodes, rawEdges, 'flujograma'),
    edges: rawEdges,
    approval: 'pendiente',
    updatedAt: new Date().toISOString(),
  };
}

export function createUid(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}
