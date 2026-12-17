import { z } from 'zod';

export const ALLOWED_CONTROL_ACTIONS = [
  'tts:pause',
  'tts:resume',
  'tts:skip',
  'tts:purge',
  'alerts:pause',
  'alerts:resume',
  'alerts:skip',
  'alerts:purge',
  'audio:mute_all',
  'audio:unmute_all',
  'soundboard:stop_all',
  'scoreboard:reset',
  'goals:reset',
  'vip:clear',
  'game:kill_switch',
  'game:enable',
  'game:disable',
  'tiktok:disconnect'
];

export const controlActionSchema = z.object({
  action: z.enum(ALLOWED_CONTROL_ACTIONS),
  payload: z.record(z.unknown()).optional()
});

export const simulateSchema = z.object({
  type: z.enum(['chat', 'gift', 'like', 'follow', 'share', 'viewers', 'vip_message']),
  data: z.object({
    user: z.string().trim().min(1).max(64).optional(),
    message: z.string().max(400).optional(),
    giftName: z.string().trim().min(1).max(80).optional(),
    giftId: z.number().int().nonnegative().optional(),
    coins: z.number().int().min(0).max(1000000).optional(),
    repeatCount: z.number().int().min(1).max(9999).optional(),
    repeatEnd: z.boolean().optional(),
    likeCount: z.number().int().min(1).max(100000).optional(),
    viewerCount: z.number().int().min(0).max(10000000).optional(),
    isMod: z.boolean().optional(),
    isSub: z.boolean().optional(),
    isVip: z.boolean().optional()
  }).default({})
});

export const connectTikTokSchema = z.object({
  username: z.string().trim().min(1).max(64).regex(/^@?[a-zA-Z0-9._]+$/, 'Invalid TikTok username')
});

export const soundboardPlaySchema = z.object({
  soundId: z.string().trim().min(1).max(64)
});

export const ttsSpeakSchema = z.object({
  text: z.string().trim().min(1).max(400),
  user: z.string().trim().min(1).max(64).default('Killaura'),
  voice: z.string().trim().max(80).optional(),
  priority: z.number().int().min(0).max(100).optional()
});

export const gameActionTestSchema = z.object({
  action: z.enum(['jump', 'crouch', 'spin', 'drop_item', 'blindness_overlay', 'invert_brief']),
  durationMs: z.number().int().min(100).max(10000).default(1500),
  simulate: z.boolean().default(true)
});

export function validatePayload(schema, raw) {
  const result = schema.safeParse(raw);
  if (!result.success) {
    return {
      ok: false,
      error: result.error.issues.map((i) => `${i.path.join('.') || 'root'}: ${i.message}`).join('; ')
    };
  }
  return { ok: true, data: result.data };
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
