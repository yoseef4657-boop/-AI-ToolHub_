export type AppView =
  | 'overview'
  | 'chat'
  | 'tools'
  | 'workbench'
  | 'scanner'
  | 'organizer'
  | 'builder'
  | 'voice'
  | 'model3d'
  | 'room'
  | 'history';

export interface SearchLinkItem {
  title: string;
  url: string;
  source: 'google' | 'youtube' | 'web';
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
  kind?: 'text' | 'image' | 'app';
  imageUrl?: string;
  imageTitle?: string;
  attachmentUrl?: string;
  aspectRatio?: '1:1' | '16:9' | '9:16' | '4:3' | '3:4';
  appProject?: SavedWebProject;
  analysisReport?: DeconstructReport;
  searchLinks?: SearchLinkItem[];
}

export type CategoryId =
  | 'data-analysis'
  | 'data-cleaning'
  | 'files-vision'
  | 'web-apps'
  | 'writing-editing'
  | 'translation-lang'
  | 'coding-automation'
  | 'business-finance'
  | 'marketing-content'
  | 'study-productivity';

export type ToolInputMode = 'text' | 'data' | 'image' | 'code';
export type ToolOutputFormat = 'markdown' | 'json' | 'code';

export interface ToolCategory {
  id: CategoryId;
  title: string;
  shortTitle: string;
  description: string;
  defaultInputMode: ToolInputMode;
}

export interface ToolDef {
  id: string;
  index: number;
  categoryId: CategoryId;
  name: string;
  description: string;
  inputMode: ToolInputMode;
  outputFormat: ToolOutputFormat;
  placeholder: string;
  exampleInput: string;
  systemPrompt: string;
}

export interface RawToolTuple {
  name: string;
  desc: string;
  example: string;
  mode?: ToolInputMode;
  format?: ToolOutputFormat;
}

export interface ParsedDataSummary {
  fileName: string;
  rowCount: number;
  columnCount: number;
  headers: string[];
  previewRows: string[][];
  numericStats: Array<{
    column: string;
    count: number;
    missing: number;
    min: number;
    max: number;
    avg: number;
    sum: number;
  }>;
  missingCellsTotal: number;
  rawTextForAi: string;
}

export interface ToolRunHistoryItem {
  id: string;
  toolId: string;
  toolName: string;
  categoryTitle: string;
  inputPreview: string;
  output: string;
  createdAt: number;
}

export interface ScannedFileItem {
  id: string;
  originalName: string;
  mimeType: string;
  size: number;
  previewUrl?: string;
  base64: string;
  status: 'pending' | 'scanning' | 'done' | 'error';
  errorMessage?: string;
  result?: {
    docType: string;
    suggestedName: string;
    targetFolder: string;
    summary: string;
    extractedText: string;
    dateDetected: string;
    amountDetected: string;
    entities: string[];
    tags: string[];
  };
}

export interface LocalFileEntry {
  id: string;
  name: string;
  relativePath: string;
  size: number;
  type: string;
  lastModified: number;
  fileObj?: File;
  isSample?: boolean;
}

export interface OrganizeOperation {
  id: string;
  suggestedFolder: string;
  suggestedName: string;
  category: string;
  reason: string;
  action: 'organize' | 'rename' | 'review_duplicate' | 'keep';
  approved?: boolean;
}

export interface OrganizePlan {
  summary: string;
  warnings: string[];
  operations: OrganizeOperation[];
}

export interface RestoreManifestRecord {
  id: string;
  createdAt: number;
  rootFolderName: string;
  mode: 'fs_copy' | 'zip_export' | 'script_export';
  totalFiles: number;
  mappings: Array<{
    originalPath: string;
    destinationPath: string;
    category: string;
    action: string;
  }>;
}

export interface SavedWebProject {
  id: string;
  mode: 'browser' | 'website' | 'app';
  title: string;
  summary: string;
  prompt: string;
  html: string;
  updatedAt: number;
}

export type StudioToolTab =
  | 'build'
  | 'deconstruct'
  | 'clone'
  | 'rebuild'
  | 'version'
  | 'fix'
  | 'features';

export type StudioBuildAction = 'build' | 'clone' | 'rebuild' | 'fix' | 'add_feature';

export interface ProjectVersion {
  id: string;
  projectId: string;
  label: string;
  note?: string;
  html: string;
  title: string;
  lineCount: number;
  createdAt: number;
}

export interface DeconstructReport {
  appName: string;
  overview: string;
  howItWorks: string[];
  components: string[];
  userFlows: string[];
  dataAndState: string[];
  uiPatterns: string[];
  upgrades?: string[];
  cloneBlueprint: string;
}

export interface SiteDnaInfo {
  url: string;
  hostname: string;
  isYouTube: boolean;
  fetched: boolean;
  warning?: string;
  title: string;
  palette: string[];
  fonts: string[];
  techStack: string[];
  sections: string[];
  interactiveSignals: string[];
  imageCount: number;
  linkCount: number;
  formCount: number;
}

export interface BuildQualityStats {
  htmlLines: number;
  cssLines: number;
  jsLines: number;
  interactiveCount: number;
  hasDarkMode: boolean;
  hasLocalStorage: boolean;
}

export interface AuditIssue {
  severity: 'high' | 'medium' | 'low';
  category: 'bug' | 'security' | 'ux' | 'performance';
  title: string;
  detail: string;
  fix: string;
  source?: 'local' | 'ai';
}

export interface AuditReport {
  score: number;
  summary: string;
  issues: AuditIssue[];
}

export interface SuggestedFeature {
  title: string;
  description: string;
  impact: 'high' | 'medium';
  category: string;
}

export interface FeaturesReport {
  summary: string;
  existingFeatures: string[];
  suggestedFeatures: SuggestedFeature[];
}

export type VoiceActionIntent =
  | 'open_app'
  | 'search_web'
  | 'search_youtube'
  | 'open_maps'
  | 'internal_view'
  | 'call_prompt'
  | 'blocked'
  | 'unknown';

export interface VoiceActionPlan {
  intent: VoiceActionIntent;
  targetId?: string;
  query?: string;
  phone?: string;
  internalView?: AppView;
  displayTitle: string;
  reason: string;
  riskLevel: 'low' | 'medium' | 'blocked';
  requiresConfirmation: boolean;
}

export interface VoiceLogEntry {
  id: string;
  command: string;
  title: string;
  status: 'approved' | 'blocked' | 'cancelled';
  reason: string;
  createdAt: number;
}

export type Model3DMode = 'relief' | 'cutout' | 'composite';
export type Model3DShape = 'box' | 'sphere' | 'cylinder' | 'cone' | 'torus' | 'capsule' | 'lathe';

export interface Model3DPart {
  name: string;
  shape: Model3DShape;
  pos: [number, number, number];
  rot: [number, number, number];
  scale: [number, number, number];
  color: string;
  roughness: number;
  metalness: number;
}

export interface Model3DBlueprint {
  objectName: string;
  category: string;
  summary: string;
  recommendedMode: Model3DMode;
  dominantColor: string;
  accentColor: string;
  roughness: number;
  metalness: number;
  depthScale: number;
  parts: Model3DPart[];
}

export type AiRoomStationId =
  | 'desk_code'
  | 'table_3d'
  | 'archive'
  | 'holo_screen'
  | 'lounge'
  | 'portal';

export type AiRoomActionType =
  | 'write_file'
  | 'edit_file'
  | 'delete_file'
  | 'spawn_prop'
  | 'spawn_friend'
  | 'talk_friend'
  | 'propose_upgrade'
  | 'set_lights'
  | 'rest'
  | 'sculpt_3d'
  | 'organize'
  | 'reflect';

export type AiRoomPropShape = 'cube' | 'pyramid' | 'crystal' | 'sphere' | 'ring';

export interface AiRoomVirtualFile {
  id: string;
  name: string;
  kind: 'code' | 'note' | 'model' | 'log';
  content: string;
  updatedAt: number;
}

export type AiRoomGender = 'male' | 'female';
export type AiRoomVoiceName = 'Puck' | 'Charon' | 'Fenrir' | 'Kore' | 'Zephyr';

export interface AiRoomFriend {
  id: string;
  name: string;
  role: string;
  color: string;
  gender: AiRoomGender;
  voice: AiRoomVoiceName;
  station: AiRoomStationId;
  mood: string;
  createdAt: number;
}

export interface AiRoomReply {
  speaker: string;
  role: string;
  gender: AiRoomGender;
  voice: AiRoomVoiceName;
  text: string;
  color: string;
  isMain?: boolean;
  testScore?: number;
  testGrade?: string;
}

export interface AiRoomProposal {
  id: string;
  title: string;
  detail: string;
  status: 'new' | 'applied';
  createdAt: number;
}

export interface AiRoomDecision {
  targetStation: AiRoomStationId;
  action: AiRoomActionType;
  thought: string;
  speech: string;
  mood: string;
  fileName?: string;
  fileContent?: string;
  accentColor?: string;
  propShape?: AiRoomPropShape;
  friendName?: string;
  friendRole?: string;
  friendColor?: string;
  friendGender?: AiRoomGender;
  friendVoice?: AiRoomVoiceName;
  proposalTitle?: string;
  proposalDetail?: string;
  replies?: AiRoomReply[];
  energyDelta: number;
  source?: 'ai' | 'local';
}

export interface AiRoomLogEntry {
  id: string;
  station: AiRoomStationId;
  action: AiRoomActionType;
  thought: string;
  speech?: string;
  speaker?: string;
  gender?: AiRoomGender;
  voice?: AiRoomVoiceName;
  color?: string;
  detail?: string;
  imageDataUrl?: string;
  fileActionLabel?: string;
  sources?: Array<{ title: string; url: string }>;
  platformActions?: AiRoomPlatformAction[];
  testScore?: number;
  testGrade?: string;
  latencyMs?: number;
  learnedRuleLabel?: string;
  webAccessed?: boolean;
  webFetchedUrl?: string;
  searchTrace?: {
    query: string;
    engines: string[];
    sites: Array<{ title: string; domain: string; url: string; fetched?: boolean }>;
  };
  source: 'ai' | 'local' | 'observer' | 'friend';
  createdAt: number;
}

export interface AiRoomPlatformAction {
  type: 'navigate' | 'open_tool' | 'open_category' | 'open_project' | 'toggle_favorite' | 'set_dark_mode';
  target?: string;
  label: string;
  enabled?: boolean;
  executed?: boolean;
}

export interface AiRoomEvolutionEntry {
  id: string;
  version: string;
  summary: string;
  changes: string[];
  createdAt: number;
}

