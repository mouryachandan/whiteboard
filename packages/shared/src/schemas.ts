import { z } from 'zod';
import type { Role } from './roles.js';

export const RoleSchema = z.enum(['owner', 'editor', 'commenter', 'viewer']);
export const ShareRoleSchema = z.enum(['editor', 'commenter', 'viewer']);
export const BoardTemplateSchema = z.enum(['blank', 'brainstorm', 'architecture', 'retro']);
export const TextAlignSchema = z.enum(['left', 'center', 'right']);
export const FontWeightSchema = z.enum(['normal', 'medium', 'semibold', 'bold']);
export const ConnectorStyleSchema = z.enum(['straight', 'curved', 'orthogonal']);
export const ArrowTypeSchema = z.enum(['none', 'arrow', 'dot']);

export type ObjectType = 'sticky' | 'rectangle' | 'ellipse' | 'text' | 'connector' | 'frame';
export type ConnectorStyle = z.infer<typeof ConnectorStyleSchema>;
export type ArrowType = z.infer<typeof ArrowTypeSchema>;
export type AIJobType = 'cluster' | 'diagram' | 'summary';
export type AIJobStatus = 'queued' | 'processing' | 'completed' | 'failed';

// -------- Auth / Workspace / Board / Comment Schemas --------

export const RegisterSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(180).transform((v) => v.toLowerCase()),
  password: z.string().min(6).max(128),
});

export const LoginSchema = z.object({
  email: z.string().trim().email().max(180).transform((v) => v.toLowerCase()),
  password: z.string().min(1).max(128),
});

export const CreateWorkspaceSchema = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(500).optional().default(''),
});

export const UpdateWorkspaceSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  description: z.string().trim().max(500).optional(),
});

export const CreateBoardSchema = z.object({
  workspaceId: z.string().uuid(),
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).optional().default(''),
  thumbnailColor: z.string().trim().max(32).optional().default('#4F46E5'),
  template: BoardTemplateSchema.optional().default('brainstorm'),
});

export const UpdateBoardSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().max(500).optional(),
  thumbnailColor: z.string().trim().max(32).optional(),
});

export const AddMemberSchema = z.object({
  email: z.string().trim().email().max(180).transform((v) => v.toLowerCase()),
  role: RoleSchema,
});

export const UpdateMemberRoleSchema = z.object({
  role: RoleSchema,
});

export const CreateShareLinkSchema = z.object({
  role: ShareRoleSchema,
  expiresInHours: z.number().positive().max(24 * 365).nullable().optional(),
});

export const CreateVersionSchema = z.object({
  label: z.string().trim().min(1).max(120),
});

export const CreateCommentSchema = z.object({
  objectId: z.string().max(128).nullable().optional().default(null),
  x: z.number().finite().nullable().optional().default(null),
  y: z.number().finite().nullable().optional().default(null),
  body: z.string().trim().min(1).max(2000),
});

export const CreateReplySchema = z.object({
  body: z.string().trim().min(1).max(2000),
});

// -------- Canvas Object Schemas --------

const BaseObjectFields = {
  id: z.string().min(1).max(128),
  x: z.number().finite(),
  y: z.number().finite(),
  width: z.number().finite().min(1),
  height: z.number().finite().min(1),
  fill: z.string().default('#FFFFFF'),
  stroke: z.string().default('#334155'),
  strokeWidth: z.number().finite().min(0).optional(),
  opacity: z.number().finite().min(0).max(1).optional(),
  locked: z.boolean().optional(),
  text: z.string().default(''),
  textColor: z.string().optional(),
  fontSize: z.number().finite().positive().optional(),
  fontWeight: FontWeightSchema.optional(),
  textAlign: TextAlignSchema.optional(),
  createdBy: z.string(),
  updatedBy: z.string(),
  createdAt: z.number(),
  updatedAt: z.number(),
};

export const StickyNoteObjectSchema = z.object({
  ...BaseObjectFields,
  type: z.literal('sticky'),
  authorName: z.string().optional(),
  theme: z.string().optional(),
});

export const RectangleObjectSchema = z.object({
  ...BaseObjectFields,
  type: z.literal('rectangle'),
  borderRadius: z.number().finite().min(0).optional(),
});

export const EllipseObjectSchema = z.object({
  ...BaseObjectFields,
  type: z.literal('ellipse'),
});

export const TextObjectSchema = z.object({
  ...BaseObjectFields,
  type: z.literal('text'),
});

export const FrameObjectSchema = z.object({
  ...BaseObjectFields,
  type: z.literal('frame'),
  title: z.string().default('Frame'),
  isCluster: z.boolean().optional(),
});

export const ConnectorObjectSchema = z.object({
  ...BaseObjectFields,
  type: z.literal('connector'),
  startObjectId: z.string().nullable().default(null),
  endObjectId: z.string().nullable().default(null),
  startX: z.number().finite(),
  startY: z.number().finite(),
  endX: z.number().finite(),
  endY: z.number().finite(),
  startArrow: ArrowTypeSchema.optional(),
  endArrow: ArrowTypeSchema.optional(),
  connectorStyle: ConnectorStyleSchema.optional(),
  dashed: z.boolean().optional(),
});

export const BoardObjectSchema = z.discriminatedUnion('type', [
  StickyNoteObjectSchema,
  RectangleObjectSchema,
  EllipseObjectSchema,
  TextObjectSchema,
  FrameObjectSchema,
  ConnectorObjectSchema,
]);

export const PatchObjectSchema = z
  .object({
    x: z.number().finite().optional(),
    y: z.number().finite().optional(),
    width: z.number().finite().min(1).optional(),
    height: z.number().finite().min(1).optional(),
    fill: z.string().optional(),
    stroke: z.string().optional(),
    strokeWidth: z.number().finite().min(0).optional(),
    opacity: z.number().finite().min(0).max(1).optional(),
    locked: z.boolean().optional(),
    text: z.string().optional(),
    title: z.string().optional(),
    textColor: z.string().optional(),
    fontSize: z.number().finite().positive().optional(),
    fontWeight: FontWeightSchema.optional(),
    textAlign: TextAlignSchema.optional(),
    borderRadius: z.number().finite().min(0).optional(),
    connectorStyle: ConnectorStyleSchema.optional(),
    startArrow: ArrowTypeSchema.optional(),
    endArrow: ArrowTypeSchema.optional(),
    dashed: z.boolean().optional(),
    theme: z.string().optional(),
  })
  .passthrough();

export type StickyNoteObject = z.infer<typeof StickyNoteObjectSchema>;
export type RectangleObject = z.infer<typeof RectangleObjectSchema>;
export type EllipseObject = z.infer<typeof EllipseObjectSchema>;
export type TextObject = z.infer<typeof TextObjectSchema>;
export type FrameObject = z.infer<typeof FrameObjectSchema>;
export type ConnectorObject = z.infer<typeof ConnectorObjectSchema>;
export type BoardObject = z.infer<typeof BoardObjectSchema>;

// -------- AI Schemas & Types --------

export const AIClusterRequestSchema = z.object({
  noteIds: z.array(z.string().min(1)).min(1),
  anchorX: z.number().finite().optional(),
  anchorY: z.number().finite().optional(),
});

export const AIDiagramRequestSchema = z.object({
  prompt: z.string().trim().min(3).max(1000),
  originX: z.number().finite().optional(),
  originY: z.number().finite().optional(),
});

export const AISummaryRequestSchema = z.object({
  focus: z.string().trim().max(300).optional(),
});

export const AIClusterItemSchema = z.object({
  theme: z.string().min(1),
  summary: z.string().optional().default(''),
  color: z.string().default('#EEF2FF'),
  noteIds: z.array(z.string()).default([]),
});

export const AIClusterResultSchema = z.object({
  clusters: z.array(AIClusterItemSchema),
  unassignedIds: z.array(z.string()).optional().default([]),
  provider: z.string().optional().default('heuristic'),
  model: z.string().optional().default('mirro-semantic-v1'),
});

export const AIDiagramNodeSchema = z.object({
  key: z.string().min(1),
  type: z.enum(['rectangle', 'ellipse', 'sticky', 'text']).default('rectangle'),
  label: z.string().min(1),
  subtitle: z.string().optional().default(''),
  x: z.number().finite(),
  y: z.number().finite(),
  width: z.number().finite().positive().default(190),
  height: z.number().finite().positive().default(78),
  fill: z.string().default('#EFF6FF'),
  stroke: z.string().default('#2563EB'),
  textColor: z.string().optional().default('#0F172A'),
  layer: z.number().int().optional(),
});

export const AIDiagramEdgeSchema = z.object({
  from: z.string().min(1),
  to: z.string().min(1),
  label: z.string().optional().default(''),
  style: ConnectorStyleSchema.optional().default('curved'),
  dashed: z.boolean().optional().default(false),
});

export const AIDiagramResultSchema = z.object({
  title: z.string().min(1),
  description: z.string().optional().default(''),
  nodes: z.array(AIDiagramNodeSchema),
  edges: z.array(AIDiagramEdgeSchema).default([]),
  provider: z.string().optional().default('heuristic'),
  model: z.string().optional().default('mirro-architect-v1'),
});

export const AISummaryActionItemSchema = z.object({
  title: z.string().min(1),
  owner: z.string().optional().default('Unassigned'),
  priority: z.enum(['high', 'medium', 'low']).default('medium'),
  category: z.string().optional().default('Product'),
});

export const AISummaryResultSchema = z.object({
  headline: z.string(),
  discussionPoints: z.array(z.string()).default([]),
  keyDecisions: z.array(z.string()).default([]),
  openQuestions: z.array(z.string()).default([]),
  actionItems: z.array(AISummaryActionItemSchema).default([]),
  themes: z
    .array(z.object({ name: z.string(), count: z.number() }))
    .optional()
    .default([]),
  stats: z
    .object({
      totalObjects: z.number(),
      stickyNotes: z.number(),
      shapes: z.number(),
      connectors: z.number(),
      frames: z.number(),
    })
    .optional(),
  provider: z.string().optional().default('heuristic'),
  model: z.string().optional().default('mirro-summary-v1'),
});

export type AIClusterItem = z.infer<typeof AIClusterItemSchema>;
export type AIClusterResult = z.infer<typeof AIClusterResultSchema>;
export type AIDiagramNode = z.infer<typeof AIDiagramNodeSchema>;
export type AIDiagramEdge = z.infer<typeof AIDiagramEdgeSchema>;
export type AIDiagramResult = z.infer<typeof AIDiagramResultSchema>;
export type AISummaryActionItem = z.infer<typeof AISummaryActionItemSchema>;
export type AISummaryResult = z.infer<typeof AISummaryResultSchema>;

// -------- DTO Interfaces --------

export interface UserSummary {
  id: string;
  name: string;
  email: string;
  avatarColor: string;
}

export interface WorkspaceDTO {
  id: string;
  name: string;
  description: string;
  ownerId: string;
  role: Role;
  boardCount?: number;
  memberCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface BoardDTO {
  id: string;
  workspaceId: string;
  name: string;
  description: string;
  thumbnailColor: string;
  createdBy: string;
  role: Role;
  objectCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface CollaboratorDTO {
  userId: string;
  name: string;
  email: string;
  avatarColor: string;
  role: Role;
  source: 'owner' | 'board' | 'workspace';
}

export interface ShareLinkDTO {
  id: string;
  boardId: string;
  token: string;
  role: Role;
  expiresAt: string | null;
  createdBy: string;
  revokedAt: string | null;
  createdAt: string;
}

export interface BoardVersionDTO {
  id: string;
  boardId: string;
  versionNumber: number;
  label: string;
  trigger: 'manual' | 'auto' | 'restore' | 'ai';
  objectCount: number;
  byteSize: number;
  createdBy: string | null;
  createdByName?: string | null;
  createdAt: string;
}

export interface CommentReplyDTO {
  id: string;
  commentId: string;
  authorId: string;
  authorName: string;
  authorColor: string;
  body: string;
  mentions: string[];
  createdAt: string;
  updatedAt: string;
}

export interface CommentThreadDTO {
  id: string;
  boardId: string;
  objectId: string | null;
  x: number | null;
  y: number | null;
  authorId: string;
  authorName: string;
  authorColor: string;
  body: string;
  mentions: string[];
  resolved: boolean;
  resolvedBy: string | null;
  createdAt: string;
  updatedAt: string;
  replies: CommentReplyDTO[];
}

export interface NotificationDTO {
  id: string;
  userId: string;
  type: 'mention' | 'comment' | 'share' | 'ai_complete' | 'role_change';
  title: string;
  body: string;
  boardId: string | null;
  commentId: string | null;
  objectId: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface AIJobDTO {
  id: string;
  boardId: string;
  type: AIJobType;
  status: AIJobStatus;
  requestedBy: string;
  input: Record<string, unknown>;
  result: AIClusterResult | AIDiagramResult | AISummaryResult | null;
  appliedToBoard: boolean;
  error: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface AwarenessState {
  user: {
    id: string;
    name: string;
    color: string;
    role: Role;
  };
  cursor?: {
    x: number;
    y: number;
    visible: boolean;
  };
  selectedIds?: string[];
  editingObjectId?: string | null;
  lastActiveAt: number;
}

export function extractMentions(text: string): string[] {
  const regex = /@([a-zA-Z0-9._-]{2,40})/g;
  const found = new Set<string>();
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    found.add(match[1].toLowerCase());
  }
  return Array.from(found);
}

