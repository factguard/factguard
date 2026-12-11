// M1c: GPT가 뽑은 장소 이름 다듬기(코드만, LLM 없음). 같은 글에서도 "명동 번화가", "강남 코엑스"처럼
// 활동어·큰 지역명이 붙어 나와 장소 연결이 실패하는 것을 막는다. 원래 이름은 quote에 남는다.

// 끝의 활동어. 공백 뒤의 끝 단어만 지운다(긴 것부터 맞춘다).
const ACTIVITY_WORDS = ["브런치 점심", "점심", "저녁", "디너", "식사", "산책", "관람", "투어", "번화가", "구경", "이동", "인근"].sort(
  (a, b) => b.length - a.length,
);
// 앞의 큰 지역 접두어. 나머지가 2글자 이상일 때만 뺀다.
const AREA_PREFIX = /^(강남|강북|서울)\s+(.+)$/;
const MIN_REST = 2;

function stripActivity(name: string): string {
  let cur = name;
  for (;;) {
    const word = ACTIVITY_WORDS.find((w) => cur.endsWith(" " + w));
    if (!word) return cur;
    cur = cur.slice(0, -(word.length + 1)).trimEnd();
  }
}

export function cleanPlaceName(name: string): string {
  const original = name.trim();
  let cur = stripActivity(original);
  // 활동어만 남았으면(다 지워진 것과 같음) 원래 이름을 둔다.
  if (!cur || ACTIVITY_WORDS.includes(cur)) return original;

  const m = AREA_PREFIX.exec(cur);
  if (m && m[2].trim().length >= MIN_REST) cur = m[2].trim();
  return cur;
}
