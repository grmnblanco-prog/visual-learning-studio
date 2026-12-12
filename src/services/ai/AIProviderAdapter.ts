import {
  AIExecutionLog,
  Assessment,
  BibliographicCoverInfo,
  Carousel,
  CarouselFormat,
  CarouselPalette,
  CriticalAnalysis,
  DepthLevel,
  Infographic,
  InfographicStructure,
  KnowledgeGraph,
  MindMap,
  MindMapLayoutMode,
  Presentation,
  Project,
  Sketchnote,
  SketchnoteStyle,
  SourceSegment,
  Storyboard,
  StudyManual,
  UrlIngestResult,
  VisualStyleId,
} from '../../types';

export interface ProjectContextConfig {
  projectId: string;
  name: string;
  category: string;
  outputLanguage: string;
  targetAudience: string;
  depthLevel: DepthLevel;
  learningObjectives: string[];
}

export interface AIResult<T> {
  data: T;
  log: AIExecutionLog;
}

export interface MediaAnalysisPayload extends BibliographicCoverInfo {
  extractedText: string;
  summary: string;
  detectedConcepts: string[];
}

export type ImageGenerationMode = 'auto' | 'ideogram-oss' | 'gemini-image' | 'whiteboard-svg';

export interface ImageProviderStatus {
  configured: boolean;
  reachable: boolean;
  provider: 'ideogram-oss';
  model: string;
  mode: string;
  endpoint?: string;
  geminiAvailable: boolean;
  svgAvailable: boolean;
  message: string;
}

export interface GeneratedSceneImagePayload {
  imageUrl: string;
  provider: 'ideogram-oss' | 'gemini-image' | 'whiteboard-svg';
  finalPrompt: string;
}

export interface NarrationAudioPayload {
  audioDataUrl: string;
  durationSec: number;
  voiceName: string;
}

export interface WhiteboardSceneDesign {
  sceneNumber: number;
  onScreenText: string;
  didacticObjective: string;
  whiteboardLayout: string;
  whiteboardElements: string[];
  imagePrompt: string;
}

export interface AIProviderAdapter {
  extractKnowledge(
    segments: Array<{
      sourceId: string;
      sourceTitle: string;
      segment: SourceSegment;
    }>,
    projectConfig: ProjectContextConfig
  ): Promise<AIResult<KnowledgeGraph>>;

  analyzeMediaSource(
    base64Data: string,
    mimeType: string,
    fileName: string,
    prompt?: string
  ): Promise<AIResult<MediaAnalysisPayload>>;

  ingestUrlResource(
    url: string,
    options?: {
      outputLanguage?: string;
      depthLevel?: DepthLevel;
      targetAudience?: string;
    }
  ): Promise<AIResult<UrlIngestResult>>;

  generateCarousel(
    knowledge: KnowledgeGraph,
    templateConfig: {
      format: CarouselFormat;
      palette: CarouselPalette;
      fontStyle: 'editorial' | 'moderno' | 'tecnico';
      slideCount: number;
    },
    projectConfig: ProjectContextConfig
  ): Promise<AIResult<Carousel>>;

  generateVisualSynthesis(
    type: 'sketchnote' | 'infographic' | 'mindmap',
    knowledge: KnowledgeGraph,
    config: {
      sketchnoteStyle?: SketchnoteStyle;
      infographicStructure?: InfographicStructure;
      paletteId?: string;
      layoutMode?: MindMapLayoutMode;
    },
    projectConfig: ProjectContextConfig
  ): Promise<AIResult<Sketchnote | Infographic | MindMap>>;

  generatePresentation(
    knowledge: KnowledgeGraph,
    config: {
      theme: Presentation['theme'];
      slideCount: number;
    },
    projectConfig: ProjectContextConfig
  ): Promise<AIResult<Presentation>>;

  generateScriptAndStoryboard(
    knowledge: KnowledgeGraph,
    config: {
      targetDurationMinutes: number;
      tone: Storyboard['script']['tone'];
      pacing: Storyboard['script']['pacing'];
    },
    projectConfig: ProjectContextConfig
  ): Promise<AIResult<Storyboard>>;

  generateStudyAndAssessment(
    knowledge: KnowledgeGraph,
    config: {
      difficulty: DepthLevel;
      questionCount: number;
      flashcardCount: number;
    },
    projectConfig: ProjectContextConfig
  ): Promise<AIResult<{ manual: StudyManual; assessment: Assessment }>>;

  generateCriticalAnalysis(
    knowledge: KnowledgeGraph,
    sourcesMeta: Array<{ title: string; workLabel?: string; sourceRole?: string; wordCount: number }>,
    projectConfig: ProjectContextConfig
  ): Promise<AIResult<CriticalAnalysis>>;

  regeneratePartial<T>(
    productionType: 'carousel_slide' | 'presentation_slide' | 'storyboard_scene',
    currentItem: T,
    knowledge: KnowledgeGraph,
    instruction: string,
    projectConfig: ProjectContextConfig
  ): Promise<AIResult<T>>;

  evaluateOpenAnswer(
    questionPrompt: string,
    expectedGuide: string,
    userAnswer: string,
    knowledge: KnowledgeGraph,
    projectConfig: ProjectContextConfig
  ): Promise<AIResult<{ scoreLabel: string; feedback: string; strengths: string[]; improvements: string[] }>>;

  getImageProviderStatus(): Promise<ImageProviderStatus>;

  generateSceneImage(
    prompt: string,
    options?: {
      style?: 'whiteboard_learning' | 'whiteboard_doodle' | 'whiteboard_board' | 'default';
      mode?: ImageGenerationMode;
      width?: number;
      height?: number;
      referenceImageUrl?: string;
      boardStyle?: VisualStyleId;
    },
    projectId?: string
  ): Promise<AIResult<GeneratedSceneImagePayload>>;

  synthesizeNarration(
    text: string,
    options: { voiceName: string; style: string },
    projectId?: string
  ): Promise<AIResult<NarrationAudioPayload>>;

  designWhiteboardScenes(
    scenes: Array<{ sceneNumber: number; title: string; narration: string; visualDirection: string }>,
    outputLanguage: string,
    projectId?: string
  ): Promise<AIResult<WhiteboardSceneDesign[]>>;

  buildConfigFromProject(project: Project): ProjectContextConfig;
}
