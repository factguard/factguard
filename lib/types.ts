// 세 사람(A·F·P)이 공유하는 약속. 혼자 바꾸지 않는다.

export type TimeVerdict = "ok" | "tight" | "conflict" | "unknown";
export type FactVerdict = "confirmed" | "mismatch" | "needs_update" | "no_info" | "not_checkable";
export type Lang = "ko" | "en";
export type Weekday = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";

export type Prefs = { buffer?: "tight" | "normal" | "relaxed"; walking?: "more" | "normal" | "less" };
export type Stop = { place: string; date?: string; start?: string; stay_min?: number; quote?: string };
export type Source = { cid?: string; url?: string; label: string; as_of?: string };

export type ReasonCode =
  | "closed_weekday"
  | "closed_date"
  | "closed_rule"
  | "closed_exception"
  | "closed_after_holiday"
  | "event_out_of_period"
  | "after_last_entry"
  | "outside_hours"
  | "guided_only"
  | "guided_no_slot"
  | "cut_by_close"
  | "late"
  | "tight_slack"
  | "ok_confirmed"
  | "ok_wait_open"
  | "ok_event"
  | "no_start_time"
  | "street"
  | "not_linked"
  | "no_hours"
  | "holiday_rule_unknown"
  | "travel_unknown"
  | "license_closed"
  | "license_open"
  | "license_ambiguous";

export type Segment = {
  idx: number;
  place: { query: string; cid?: string; name_ko?: string; match: "alias" | "search" | "license" | "none" };
  date: string;
  weekday: Weekday;
  planned_start?: string;
  arrive_est?: string;
  visit_start?: string;
  stay_min: number;
  stay_src: "given" | "default";
  travel_from_prev?: { min: number | null; src: "estimate" | "none"; mode?: "walk" | "transit" };
  fact: { verdict: FactVerdict; official?: string; source?: Source };
  time: { verdict: TimeVerdict; reason: ReasonCode; slack_min?: number };
  message: string;
  notes?: string[];
  fix_hint: boolean;
};

export type VerifyResult = {
  date: string;
  weekday: Weekday;
  data_as_of: string;
  mode: "live" | "cache" | "snapshot";
  segments: Segment[];
  summary: { ok: number; tight: number; conflict: number; unknown: number };
  extraction_warnings: string[];
  next?: string;
  disclaimer: string;
};

export type FixCandidate = {
  strategy: "swap_day" | "replace_place";
  why: string;
  date: string;
  stops: Stop[];
  recheck: VerifyResult;
};

export type IsOpenResult = {
  open: boolean | null;
  reason: ReasonCode;
  message: string;
  hours_today?: { open: string; close: string; last_entry?: string };
  source?: Source;
};

export type ApiError = {
  error: { code: "BAD_INPUT" | "TOO_LONG" | "RATE_LIMIT" | "UPSTREAM" | "UNAUTHORIZED"; message: string };
};

// 데이터
export type PlaceEntry = {
  key: string;
  cid: string | null;
  name_ko: string;
  names: string[];
  group: "palace" | "museum" | "art" | "landmark" | "market" | "street" | "event";
  lat?: number;
  lng?: number;
  gu?: string;
  note?: string;
};

export type HoursRule = { months: number[]; weekdays?: Weekday[]; open: string; close: string; last_entry: string | null };

export type Answer = {
  key: string;
  cid: string;
  name_ko: string;
  type: "place" | "event";
  closed_weekdays: Weekday[];
  closed_dates: string[];
  closed_lunar: string[];
  closed_nth_weekday?: { months: number[]; nth: number; weekday: Weekday; note: string }[];
  holiday_rule: "none" | "next_weekday_if_holiday" | "unknown";
  period?: { start: string; end: string };
  hours: HoursRule[];
  guided_only?: {
    weekdays: Weekday[];
    except_holidays: boolean;
    except_last_wed: boolean;
    slots: { lang: string; times: string[]; months?: number[] }[];
    duration_min: number;
  };
  source_url: string;
  mcp_source_updated_at: string | null;
  verified_at: string | null;
  notes?: string;
};

export type Holiday = { date: string; name: string };

export type Exception = {
  id: string;
  cid: string;
  date: string;
  kind: "closed" | "hours";
  open?: string;
  close?: string;
  last_entry?: string;
  note?: string;
};

// 모듈 사이
export type OfficialPlace = {
  cid: string;
  name_ko: string;
  hours_raw: string | null;
  closed_raw: string | null;
  business_raw: string | null;
  lat: number | null;
  lng: number | null;
  address?: string;
  homepage?: string;
  source_updated_at?: string;
  fetched_at?: string;
  schedule?: { start: string | null; end: string | null; confirmed: boolean };
};

export type Linked = {
  query: string;
  key?: string;
  cid?: string;
  name_ko?: string;
  match: "alias" | "search" | "license" | "none";
  group?: PlaceEntry["group"];
  category?: "attraction" | "festival" | "restaurant" | "shopping";
  gu?: string;
  lat?: number;
  lng?: number;
};

// 식당·카페 인허가 (L1·L2에서 쓴다. 지금은 타입만)
export type LicenseRow = {
  name: string;
  gu: string;
  road: string;
  state: "open" | "closed";
  closed?: string;
  permitted?: string;
  kind: "general" | "rest" | "bakery";
  lat?: number;
  lng?: number;
};

export type LicenseHit = {
  status: "open" | "closed" | "ambiguous" | "none";
  n_open: number;
  n_closed: number;
  row?: LicenseRow;
  example?: string;
};

export type LicenseIndex = {
  built_at: string;
  data_date: string;
  closed_since: string;
  counts: Record<string, number>;
  by_name: Record<string, LicenseRow[]>;
  open_names: string[];
};

export type LatLng = { lat: number; lng: number };

export type TravelFn = (
  a: LatLng | null,
  b: LatLng | null,
  walking: "more" | "normal" | "less",
) => { min: number | null; mode?: "walk" | "transit" };

export type DayItem = { stop: Stop; linked: Linked; answer: Answer | null; official: OfficialPlace | null };

export type EngineSegment = Omit<Segment, "message"> & { params: Record<string, string | number> };
