// 판정 기준값은 여기 한 곳에만 둔다. 공용 — 혼자 바꾸지 않는다.

export const LATE_CONFLICT_MIN = 15;
export const BUFFER_MIN = { tight: 0, normal: 10, relaxed: 20 } as const;
export const STALE_DAYS = 90;
export const DEFAULT_STAY_MIN = 60;

export const DETOUR = 1.3;
export const WALK_KMH = 4.5;
export const TRANSIT_KMH = 20;
export const TRANSIT_OVERHEAD_MIN = 10;
export const WALK_LIMIT_KM = { more: 2.0, normal: 1.2, less: 0.6 } as const;

export const LIMITS = {
  MAX_STOPS: 60,
  MAX_STOPS_PER_DAY: 12,
  MAX_TEXT: 8000,
  MAX_PLACE_LEN: 100,
  STAY_MIN: 5,
  STAY_MAX: 720,
  RATE_PER_MIN: 30,
} as const;
export const TIMEOUT_MS = { SEOUL: 3000, LLM: 25000 } as const;
export const CACHE_TTL_MS = 600000;

export const LICENSE = { CLOSED_SINCE: "2022-01-01", MIN_OPEN_DAYS: 180 } as const;
