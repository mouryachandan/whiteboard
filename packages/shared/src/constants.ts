export const WS_MSG = {
  SYNC: 0,
  AWARENESS: 1,
  META: 2,
  ERROR: 3,
  PING: 4,
  PONG: 5,
} as const;

export const STICKY_COLORS = [
  '#FEF3C7', // Warm amber
  '#DBEAFE', // Soft blue
  '#DCFCE7', // Mint green
  '#FCE7F3', // Soft pink
  '#EDE9FE', // Lavender
  '#FFEDD5', // Peach
  '#F1F5F9', // Slate
] as const;

export const SHAPE_PALETTE = [
  '#FFFFFF',
  '#EEF2FF',
  '#EFF6FF',
  '#ECFDF5',
  '#FFFBEB',
  '#FDF2F8',
  '#0F172A',
] as const;

export const STROKE_PALETTE = [
  '#475569',
  '#4F46E5',
  '#2563EB',
  '#059669',
  '#D97706',
  '#DB2777',
] as const;

export const COLLABORATOR_COLORS = [
  '#4F46E5',
  '#2563EB',
  '#059669',
  '#D97706',
  '#DB2777',
  '#7C3AED',
  '#0891B2',
  '#EA580C',
] as const;

export function pickCollaboratorColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return COLLABORATOR_COLORS[hash % COLLABORATOR_COLORS.length];
}

