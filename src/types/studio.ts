export type DepthLevel = 'basico' | 'intermedio' | 'avanzado';

export type ApprovalState = 'pendiente' | 'aprobado' | 'revisar';

export type KnowledgeOrigin = 'fuente' | 'inferencia_ia';

export type EvidenceLevel =
  | 'en_el_texto'
  | 'interpretacion'
  | 'contexto_externo'
  | 'no_verificable';

export type SourceAccessRole =
  | 'contenido_completo'
  | 'fragmento_parcial'
  | 'portada_bibliografica';

export type SourceFileType =
  | 'text'
  | 'markdown'
  | 'csv'
  | 'html'
  | 'image'
  | 'pdf'
  | 'video_url'
  | 'web_url';

export interface Citation {
  id: string;
  sourceId: string;
  sourceTitle: string;
  segmentId: string;
  segmentLabel: string;
  excerpt: string;
  origin: KnowledgeOrigin;
  evidenceLevel?: EvidenceLevel;
}

export interface SourceSegment {
  id: string;
  sourceId: string;
  index: number;
  label: string; // e.g., "Sección 1", "Página 2", "Bloque A"
  content: string;
  charCount: number;
}

export interface BibliographicCoverInfo {
  isBookCover?: boolean;
  detectedTitle?: string;
  detectedAuthor?: string;
  detectedEdition?: string;
  contentAccessWarning?: string;
}

export interface Source {
  id: string;
  projectId: string;
  title: string;
  workLabel?: string;
  sourceRole?: SourceAccessRole;
  type: SourceFileType;
  mimeType: string;
  contentHash: string;
  rawText: string;
  mediaDataUrl?: string; // base64 data URL for images or small PDFs
  fileSizeBytes: number;
  metadata: {
    author?: string;
    wordCount: number;
    segmentCount: number;
    extractedByAI?: boolean;
    sourceUrl?: string;
    bibliographicInfo?: BibliographicCoverInfo;
  };
  segments: SourceSegment[];
  createdAt: string;
}

export interface LearningObjective {
  id: string;
  text: string;
  bloomLevel: string;
  approval: ApprovalState;
  isManuallyEdited?: boolean;
}

export interface Concept {
  id: string;
  name: string;
  importance: 'principal' | 'secundario';
  summary: string;
  origin: KnowledgeOrigin;
  evidenceLevel?: EvidenceLevel;
  citations: Citation[];
  approval: ApprovalState;
  isManuallyEdited?: boolean;
}

export interface Definition {
  id: string;
  term: string;
  definition: string;
  context?: string;
  origin: KnowledgeOrigin;
  evidenceLevel?: EvidenceLevel;
  citations: Citation[];
  approval: ApprovalState;
  isManuallyEdited?: boolean;
}

export interface Evidence {
  id: string;
  summary: string;
  dataPoint?: string;
  citation?: Citation;
}

export interface Claim {
  id: string;
  statement: string;
  evidence: Evidence[];
  confidence: 'alta' | 'media' | 'baja';
  origin: KnowledgeOrigin;
  evidenceLevel?: EvidenceLevel;
  citations: Citation[];
  approval: ApprovalState;
  isManuallyEdited?: boolean;
}

export interface Example {
  id: string;
  title: string;
  description: string;
  conceptId?: string;
  origin: KnowledgeOrigin;
  evidenceLevel?: EvidenceLevel;
  citations: Citation[];
  approval: ApprovalState;
  isManuallyEdited?: boolean;
}

export interface ProcedureStep {
  stepNumber: number;
  title: string;
  instruction: string;
  tip?: string;
}

export interface Procedure {
  id: string;
  title: string;
  goal: string;
  steps: ProcedureStep[];
  origin: KnowledgeOrigin;
  evidenceLevel?: EvidenceLevel;
  citations: Citation[];
  approval: ApprovalState;
  isManuallyEdited?: boolean;
}

export interface Relationship {
  id: string;
  fromConcept: string;
  toConcept: string;
  relationLabel: string;
  description?: string;
  origin: KnowledgeOrigin;
  evidenceLevel?: EvidenceLevel;
  citations: Citation[];
  approval: ApprovalState;
  isManuallyEdited?: boolean;
}

export interface GlossaryTerm {
  id: string;
  term: string;
  meaning: string;
  origin: KnowledgeOrigin;
  evidenceLevel?: EvidenceLevel;
  citations: Citation[];
  approval: ApprovalState;
  isManuallyEdited?: boolean;
}

export interface Question {
  id: string;
  question: string;
  rationale: string;
  origin: KnowledgeOrigin;
  evidenceLevel?: EvidenceLevel;
  citations: Citation[];
  approval: ApprovalState;
  isManuallyEdited?: boolean;
}

export interface Contradiction {
  id: string;
  topic: string;
  sideA: string;
  sideB: string;
  note: string;
  evidenceLevel?: EvidenceLevel;
  citations: Citation[];
  approval: ApprovalState;
  isManuallyEdited?: boolean;
}

export interface MasterSheetMeta {
  bibliographicRef?: {
    title?: string;
    author?: string;
    editionOrYear?: string;
    discipline?: string;
  };
  centralThesis: string;
  coverageScope: {
    analyzedScope: string;
    missingOrUnavailable: string;
    representativenessNote: string;
  };
  chapterSummaries: Array<{
    title: string;
    keyIdea: string;
    sourceLabel?: string;
  }>;
  authorLimitations: string[];
  proposedApplications: Array<{
    application: string;
    context: string;
    originNote: 'aplicacion_analista' | 'sugerido_en_fuente';
  }>;
}

export interface KnowledgeGraph {
  id: string;
  projectId: string;
  structuredSummary: string;
  masterSheet?: MasterSheetMeta;
  learningSequence: string[];
  learningObjectives: LearningObjective[];
  concepts: Concept[];
  definitions: Definition[];
  claims: Claim[];
  examples: Example[];
  procedures: Procedure[];
  relationships: Relationship[];
  glossary: GlossaryTerm[];
  openQuestions: Question[];
  contradictions: Contradiction[];
  updatedAt: string;
}

// --- PRODUCTION TYPES ---

export type ProductionKind =
  | 'carousel'
  | 'mindmap'
  | 'sketchnote'
  | 'infographic'
  | 'presentation'
  | 'audiovisual'
  | 'manual'
  | 'assessment'
  | 'analysis';

export type CarouselFormat = '1080x1350' | '1080x1080' | '1080x1920';
export type CarouselLayout = 'centrado' | 'dividido' | 'tarjeta' | 'cita' | 'pasos';
export type CarouselRole = 'portada' | 'desarrollo' | 'resumen' | 'cta';

export interface CarouselPalette {
  id: string;
  name: string;
  bg: string;
  surface: string;
  text: string;
  muted: string;
  accent: string;
  accentText: string;
}

export interface CarouselSlide {
  id: string;
  order: number;
  role: CarouselRole;
  layout: CarouselLayout;
  eyebrow: string;
  title: string;
  subtitle: string;
  bullets: string[];
  footerAuthor: string;
  citationIds: string[];
  isManuallyEdited?: boolean;
}

export interface Carousel {
  id: string;
  projectId: string;
  title: string;
  format: CarouselFormat;
  palette: CarouselPalette;
  fontStyle: 'editorial' | 'moderno' | 'tecnico';
  visualStyle?: SlideVisualStyle;
  showSlideNumbers: boolean;
  slides: CarouselSlide[];
  approval: ApprovalState;
  updatedAt: string;
}

export type MindMapLayoutMode = 'radial' | 'jerarquico' | 'flujograma';

export type MindMapNodeRole = 'concepto' | 'inicio' | 'proceso' | 'decision' | 'fin';

export interface MindMapNode {
  id: string;
  label: string;
  notes?: string;
  x: number;
  y: number;
  color: string;
  group: string;
  level: 0 | 1 | 2;
  nodeRole?: MindMapNodeRole;
  citationIds: string[];
  isManuallyEdited?: boolean;
}

export interface MindMapEdge {
  id: string;
  sourceId: string;
  targetId: string;
  label: string;
  isManuallyEdited?: boolean;
}

export interface MindMap {
  id: string;
  projectId: string;
  title: string;
  layoutMode: MindMapLayoutMode;
  nodes: MindMapNode[];
  edges: MindMapEdge[];
  approval: ApprovalState;
  updatedAt: string;
}

export type SketchnoteStyle =
  | 'whiteboard'
  | 'manuscrito'
  | 'cuaderno'
  | 'tecnico'
  | 'minimalista'
  | 'editorial';

export interface SketchnoteBlock {
  id: string;
  title: string;
  keywords: string[];
  summary: string;
  icon: 'lightbulb' | 'target' | 'layers' | 'compass' | 'git-branch' | 'check' | 'book' | 'zap';
  x: number;
  y: number;
  width: number;
  color: string;
  highlight?: string;
  isManuallyEdited?: boolean;
}

export interface SketchnoteConnector {
  id: string;
  fromBlockId: string;
  toBlockId: string;
  label?: string;
}

export interface Sketchnote {
  id: string;
  projectId: string;
  title: string;
  subtitle: string;
  centralIdea?: string;
  takeaways?: string[];
  style: SketchnoteStyle;
  orientation: 'horizontal' | 'vertical';
  density: 'compacta' | 'equilibrada' | 'amplia';
  paletteId: string;
  blocks: SketchnoteBlock[];
  connectors: SketchnoteConnector[];
  approval: ApprovalState;
  updatedAt: string;
}

export type InfographicStructure =
  | 'cronologica'
  | 'comparativa'
  | 'jerarquica'
  | 'procesos'
  | 'estadistica'
  | 'causa_efecto';

export interface InfographicBlock {
  id: string;
  order: number;
  kicker: string;
  title: string;
  metricOrTag?: string;
  body: string;
  group?: 'A' | 'B' | 'causa' | 'efecto' | 'nivel1' | 'nivel2';
  isManuallyEdited?: boolean;
}

export interface Infographic {
  id: string;
  projectId: string;
  title: string;
  subtitle: string;
  structure: InfographicStructure;
  paletteId: string;
  blocks: InfographicBlock[];
  footerSourceNote: string;
  approval: ApprovalState;
  updatedAt: string;
}

export interface PresentationSlide {
  id: string;
  order: number;
  layout: 'titulo' | 'dos_columnas' | 'contenido' | 'cita' | 'cierre';
  title: string;
  subtitle?: string;
  bullets: string[];
  speakerNotes: string;
  citations: string[];
  isManuallyEdited?: boolean;
}

export interface Presentation {
  id: string;
  projectId: string;
  title: string;
  theme: 'estudio_claro' | 'pizarra_oscura' | 'editorial_marfil';
  visualStyle?: SlideVisualStyle;
  slides: PresentationSlide[];
  approval: ApprovalState;
  updatedAt: string;
}

export type WhiteboardSceneLayout =
  | 'concept-focus'
  | 'split-diagram'
  | 'step-flow'
  | 'comparison'
  | 'summary-board';

export interface StoryboardScene {
  id: string;
  sceneNumber: number;
  durationSeconds: number;
  didacticObjective: string;
  onScreenText: string;
  narration: string;
  visualDirection: string;
  transition: string;
  visualStyle?: 'whiteboard_learning';
  whiteboardLayout?: WhiteboardSceneLayout;
  whiteboardElements?: string[];
  imagePrompt?: string;
  generatedImageUrl?: string;
  imageGeneratorProvider?: 'ideogram-oss' | 'gemini-image' | 'whiteboard-svg';
  imageError?: string;
  /** Legacy single board (pizarra, landscape). New boards live in `boardImages`. */
  boardImageUrl?: string;
  /** Composed slides per `${visualStyle}|${orientation}` (title, boxes, icons, arrows). */
  boardImages?: Record<string, string>;
  boardImageProvider?: 'ideogram-oss' | 'gemini-image' | 'whiteboard-svg' | 'upload';
  boardImageError?: string;
  narrationAudioUrl?: string;
  narrationAudioDurationSec?: number;
  narrationAudioVoice?: string;
  narrationAudioText?: string;
  narrationAudioError?: string;
  isManuallyEdited?: boolean;
}

export type NarrationVoiceStyle = 'profesional' | 'cercano' | 'energico' | 'pausado' | 'natural';

export type VisualStyleId = 'pizarra' | 'cuaderno' | 'infografia' | 'tablero';
export type SlideVisualStyle = 'editorial' | VisualStyleId;
export type VideoOrientation = 'landscape' | 'portrait';

export interface StoryboardVideoSettings {
  visualStyle: VisualStyleId;
  orientation: VideoOrientation;
  /** Only meaningful for the 'pizarra' style; other styles always animate a full board. */
  visualMode: 'full-board' | 'composed';
  boardStyleReferenceUrl?: string;
  boardStyleReferenceName?: string;
  voiceName: string;
  voiceStyle: NarrationVoiceStyle;
  resolution: '720p' | '1080p';
  musicMode: 'generated' | 'custom' | 'none';
  customMusicDataUrl?: string;
  customMusicName?: string;
  musicVolume: number;
  markerSfx: boolean;
  transitionSfx: boolean;
  showSubtitles: boolean;
}

export interface Script {
  id: string;
  targetDurationMinutes: number;
  tone: 'didactico' | 'cercano' | 'academico' | 'ejecutivo';
  pacing: 'pausado' | 'dinamico' | 'intenso';
  hook: string;
  fullMarkdown: string;
  isManuallyEdited?: boolean;
}

export interface Storyboard {
  id: string;
  projectId: string;
  title: string;
  script: Script;
  scenes: StoryboardScene[];
  videoSettings?: StoryboardVideoSettings;
  approval: ApprovalState;
  updatedAt: string;
}

export interface ManualStep {
  id: string;
  stepNumber: number;
  title: string;
  instructions: string;
  warning?: string;
  tip?: string;
  isManuallyEdited?: boolean;
}

export interface StudyManual {
  id: string;
  projectId: string;
  title: string;
  overview: string;
  objectives: string[];
  prerequisites: string[];
  steps: ManualStep[];
  troubleshooting: Array<{ problem: string; solution: string }>;
  glossary: Array<{ term: string; definition: string }>;
  approval: ApprovalState;
  updatedAt: string;
}

export interface QuizQuestion {
  id: string;
  type: 'multiple_choice' | 'open';
  difficulty: DepthLevel;
  prompt: string;
  options?: string[];
  correctOptionIndex?: number;
  expectedAnswerGuide: string;
  explanation: string;
  citationRef?: string;
  isManuallyEdited?: boolean;
}

export interface Flashcard {
  id: string;
  front: string;
  back: string;
  tag: string;
  mastered: boolean;
  isManuallyEdited?: boolean;
}

export interface Assessment {
  id: string;
  projectId: string;
  title: string;
  difficulty: DepthLevel;
  questions: QuizQuestion[];
  flashcards: Flashcard[];
  approval: ApprovalState;
  updatedAt: string;
}

export interface CriticalAnalysis {
  id: string;
  projectId: string;
  title: string;
  critique: {
    thesisClarity: string;
    logicalConsistency: string;
    evidenceSufficiency: string;
    implicitAssumptions: string[];
    omittedPerspectives: string[];
    strengths: string[];
    weaknesses: string[];
  };
  sourceComparisons: Array<{
    dimension: string;
    entries: Array<{
      sourceTitle: string;
      position: string;
      evidenceLevel: EvidenceLevel;
    }>;
    synthesisNote: string;
  }>;
  actionPlan: {
    purpose: string;
    steps: Array<{
      id: string;
      stepNumber: number;
      title: string;
      action: string;
      expectedOutcome: string;
      indicator: string;
      origin: 'autor_en_texto' | 'recomendacion_analista';
    }>;
  };
  checklist: Array<{
    id: string;
    item: string;
    criterion: string;
    checked: boolean;
  }>;
  caseStudy: {
    title: string;
    scenario: string;
    isHypothetical: boolean;
    appliedPrinciples: string[];
    expectedLesson: string;
  };
  onePager: {
    headline: string;
    coreThesis: string;
    keyTakeaways: string[];
    keyTerms: Array<{ term: string; brief: string }>;
    firstStepToday: string;
  };
  approval: ApprovalState;
  updatedAt: string;
}

export type Production =
  | { kind: 'carousel'; data: Carousel }
  | { kind: 'mindmap'; data: MindMap }
  | { kind: 'sketchnote'; data: Sketchnote }
  | { kind: 'infographic'; data: Infographic }
  | { kind: 'presentation'; data: Presentation }
  | { kind: 'audiovisual'; data: Storyboard }
  | { kind: 'manual'; data: StudyManual }
  | { kind: 'assessment'; data: Assessment }
  | { kind: 'analysis'; data: CriticalAnalysis };

export interface Template {
  id: string;
  name: string;
  description: string;
  kind: 'carousel' | 'sketchnote' | 'infographic' | 'presentation';
  isFavorite: boolean;
  config: Record<string, unknown>;
  createdAt: string;
}

export interface VersionSnapshot {
  id: string;
  projectId: string;
  productKind: ProductionKind | 'knowledge';
  productId: string;
  label: string;
  createdAt: string;
  payload: unknown;
}

export interface AIExecutionLog {
  id: string;
  projectId: string;
  capability: string;
  model: string;
  status: 'success' | 'error';
  message?: string;
  durationMs: number;
  createdAt: string;
}

export interface AutomationRules {
  requireApprovalAfterExtraction: boolean;
  requireApprovalBeforeExport: boolean;
  preserveManualEditsByDefault: boolean;
}

export interface Project {
  id: string;
  name: string;
  description: string;
  category: string;
  outputLanguage: string;
  targetAudience: string;
  depthLevel: DepthLevel;
  learningObjectives: string[];
  automationRules: AutomationRules;
  sources: Source[];
  knowledge: KnowledgeGraph | null;
  carousels: Carousel[];
  mindMaps: MindMap[];
  sketchnotes: Sketchnote[];
  infographics: Infographic[];
  presentations: Presentation[];
  storyboards: Storyboard[];
  manuals: StudyManual[];
  assessments: Assessment[];
  criticalAnalyses?: CriticalAnalysis[];
  versions: VersionSnapshot[];
  aiLogs: AIExecutionLog[];
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceBackupFile {
  format: 'visual-learning-studio-v1';
  exportedAt: string;
  projects: Project[];
  templates: Template[];
}

export type StudioOptionKey =
  | 'carousel'
  | 'mindmap'
  | 'sketchnote'
  | 'infographic'
  | 'presentation'
  | 'audiovisual'
  | 'studyAssessment'
  | 'analysis';

export interface UrlIngestResult {
  url: string;
  resourceType: 'video' | 'web';
  provider: string;
  sourceTitle: string;
  extractedContent: string;
  suggestedProjectName: string;
  suggestedDescription: string;
  suggestedCategory: string;
  suggestedObjectives: string[];
  detectedConcepts: string[];
}

export interface StudioGenerationTask {
  key: StudioOptionKey | 'knowledge';
  label: string;
  status: 'pending' | 'running' | 'done' | 'error';
  error?: string;
}

