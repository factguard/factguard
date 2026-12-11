// 장소 연결(F5): 일정에 적힌 장소 이름을 우리 장소 목록 또는 서울관광 공식 데이터의 콘텐츠에 붙인다.
// "비슷한 이름"으로 붙이지 않는다. 틀린 장소에 붙으면 틀린 판정이 나오기 때문이다.
import { loadPlaces } from "@/lib/data";
import { CACHE_TTL_MS } from "@/lib/engine/config";
import {
  getKoCid,
  searchPlaces,
  type SearchItem,
  type SeoulGroup,
} from "@/lib/official/seoul";
import type { Linked, PlaceEntry } from "@/lib/types";

const SEARCH_GROUPS: SeoulGroup[] = [
  "attraction",
  "festival",
  "restaurant",
  "shopping",
]; // 여러 분류에 있으면 이 순서
const MAX_KEYWORD = 40;
const HANGUL = /[가-힣]/;
const LATIN = /[a-z]/i;

// 소문자, 앞뒤 공백 제거, 괄호와 그 안의 글 제거, 앞 관사 the 제거, 공백·하이픈·가운뎃점·영문 구두점 제거.
export function normalizeName(s: string): string {
  return s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\([^)]*\)/g, "")
    .trim()
    .replace(/^the\s+/, "")
    .replace(/[\s\-‐‑–—·•‧・,'’]/g, "")
    .trim();
}

// ---------- 장소 목록 ----------
// F4의 loadPlaces()로 읽는다. 파일이 바뀌지 않았으면 같은 배열을 돌려주므로,
// 배열이 바뀔 때만 별칭 표를 다시 만든다.

type Alias = { norm: string; place: PlaceEntry };
let aliasCache: { places: PlaceEntry[]; aliases: Alias[] } | null = null;

function aliases(): Alias[] {
  const places = loadPlaces();
  if (aliasCache?.places !== places) {
    const list: Alias[] = [];
    for (const place of places) {
      for (const n of new Set([place.name_ko, ...place.names])) {
        const norm = normalizeName(n);
        if (norm) list.push({ norm, place });
      }
    }
    aliasCache = { places, aliases: list };
  }
  return aliasCache.aliases;
}

function fromPlace(query: string, p: PlaceEntry): Linked {
  const out: Linked = {
    query,
    key: p.key,
    name_ko: p.name_ko,
    match: "alias",
    group: p.group,
  };
  if (p.cid) out.cid = p.cid;
  if (p.gu) out.gu = p.gu;
  if (p.lat !== undefined && p.lng !== undefined) {
    out.lat = p.lat;
    out.lng = p.lng;
  }
  return out;
}

function exactAlias(norm: string): PlaceEntry | null {
  return aliases().find((a) => a.norm === norm)?.place ?? null;
}

// query 안에 별칭이 통째로 들어 있는 경우. 여러 개면 가장 긴 별칭.
function containedAlias(norm: string): PlaceEntry | null {
  let best: Alias | null = null;
  for (const a of aliases()) {
    if (norm.includes(a.norm) && (!best || a.norm.length > best.norm.length))
      best = a;
  }
  return best?.place ?? null;
}

// ---------- 서울관광 검색 ----------

function guOf(address?: string): string | undefined {
  return address?.match(/([가-힣]{1,4}구)(?=\s|$)/)?.[1];
}

async function searchExact(
  query: string,
  norm: string,
  lang: "ko" | "en",
): Promise<Linked | null> {
  const keyword = query.trim().slice(0, MAX_KEYWORD);
  // 한 번에 0.6~1.5초라 네 분류를 동시에 부른다.
  const lists = await Promise.all(
    SEARCH_GROUPS.map((g) => searchPlaces(g, keyword, { language: lang })),
  );
  for (let i = 0; i < SEARCH_GROUPS.length; i++) {
    const hit: SearchItem | undefined = lists[i].find(
      (it) => normalizeName(it.title) === norm,
    );
    if (!hit) continue;
    const cid =
      lang === "en" && hit.id.startsWith("ENP")
        ? ((await getKoCid(hit.id)) ?? hit.id)
        : hit.id;
    const out: Linked = {
      query,
      cid,
      ...(lang === "ko" ? { name_ko: hit.title } : {}),
      match: "search",
      category: SEARCH_GROUPS[i],
    };
    const gu = guOf(hit.address);
    if (gu) out.gu = gu;
    if (hit.lat !== null && hit.lng !== null) {
      out.lat = hit.lat;
      out.lng = hit.lng;
    }
    return out;
  }
  return null;
}

// ---------- 연결 ----------

const cache = new Map<string, { at: number; value: Linked }>();

// 순서: ① 별칭 완전일치 ② 서울관광 검색(한글→ko, 영문→en·ENP는 langCids.ko로 치환) 이름 완전일치 ③ 별칭이 query 안에 통째로 있음 ④ none
// ③을 ②보다 뒤에 두는 이유: "경복궁 돌담길"처럼 공식 데이터에 따로 있는 장소를 "경복궁"으로 붙이지 않기 위해서다.
export async function linkPlace(query: string): Promise<Linked> {
  const key = query.trim();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value;

  const value = await resolve(query);
  cache.set(key, { at: Date.now(), value });
  return value;
}

async function resolve(query: string): Promise<Linked> {
  const norm = normalizeName(query);
  if (!norm) return { query, match: "none" };

  const exact = exactAlias(norm);
  if (exact) return fromPlace(query, exact);

  if (HANGUL.test(query)) {
    const found = await searchExact(query, norm, "ko");
    if (found) return found;
  } else if (LATIN.test(query)) {
    const found = await searchExact(query, norm, "en");
    if (found) return found;
  }

  const contained = containedAlias(norm);
  if (contained) return fromPlace(query, contained);

  return { query, match: "none" };
}

// 테스트 전용
export const __test = {
  reset() {
    cache.clear();
    aliasCache = null;
  },
};
