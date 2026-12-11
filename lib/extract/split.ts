// M1b: 여러 날 일정 글을 날짜 머리글로 나눈다(순수 함수). 하루씩 따로 GPT에 보내 동시에 읽기 위해서다.
// 덩어리들의 body를 "\n"으로 이으면 원문과 같다.

export type DayChunk = { header: string | null; body: string };

// GPT 호출 수 상한. 날짜가 이보다 많으면 이웃한 날끼리 묶는다(글은 LIMITS.MAX_TEXT 이하라 덩어리도 작다).
export const MAX_CHUNKS = 12;

const WEEKDAY_PAREN = String.raw`(?:\s*[(（][^)）\n]{1,4}[)）])?`;
const KO = String.raw`(?:\d{4}\s*년\s*)?\d{1,2}\s*월\s*\d{1,2}\s*일` + WEEKDAY_PAREN;
const DAY_N = String.raw`day\s*\d{1,2}`;
const MONTH = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const DOW = String.raw`(?:mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?|sun)(?:day)?\.?`;
const EN = String.raw`(?:${DOW},?\s+)?(?:${MONTH})\.?\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?`;
const ISO = String.raw`\d{4}-\d{2}-\d{2}` + WEEKDAY_PAREN;
const SLASH = String.raw`\d{1,2}/\d{1,2}` + WEEKDAY_PAREN;
const TOKEN = `(?:${KO}|${DAY_N}|${EN}|${ISO}|${SLASH})`;
// 줄 맨 앞(공백·마크다운 #·>·*·_·- 허용)에 날짜가 오는 줄. "Day 1 – 1월 12일 (화)"처럼 둘이 이어지면 함께 잡는다.
// 뒤에 숫자·":"·"/"가 바로 붙으면(시각 "10:00", "1/12/2027") 머리글이 아니다.
const HEADER_RE = new RegExp(String.raw`^[\s#>*_\-]*(${TOKEN}(?:\s*[–—\-]\s*${TOKEN})?)(?![\d:/])`, "i");

/** 머리글 줄의 날짜 부분("1월 14일 (목)"). 머리글이 아니면 null. */
export function headerDate(line: string): string | null {
  const m = HEADER_RE.exec(line);
  return m ? m[1].trim() : null;
}

// 같은 날을 가리키는지 비교할 때만 쓴다(공백·괄호 요일·대소문자 무시).
const dayKey = (token: string) => token.replace(/[(（][^)）]*[)）]/g, "").replace(/\s+/g, "").toLowerCase();

export function splitByDay(text: string): DayChunk[] {
  const lines = text.split("\n");
  const chunks: { header: string; key: string; lines: string[] }[] = [];
  const preface: string[] = [];

  for (const line of lines) {
    const date = headerDate(line);
    const last = chunks[chunks.length - 1];
    if (date !== null && (!last || last.key !== dayKey(date))) {
      chunks.push({ header: line.trim(), key: dayKey(date), lines: [line] });
    } else if (last) {
      last.lines.push(line);
    } else {
      preface.push(line);
    }
  }

  if (chunks.length < 2) return [{ header: null, body: text }];

  // 첫 머리글 앞의 글은 첫 덩어리에(원문 순서 그대로)
  chunks[0].lines.unshift(...preface);

  let out = chunks.map((c) => ({ header: c.header as string | null, body: c.lines.join("\n") }));
  if (out.length > MAX_CHUNKS) {
    const size = Math.ceil(out.length / MAX_CHUNKS);
    const packed: DayChunk[] = [];
    for (let i = 0; i < out.length; i += size) {
      const group = out.slice(i, i + size);
      packed.push({ header: group[0].header, body: group.map((c) => c.body).join("\n") });
    }
    out = packed;
  }
  return out;
}

/** 경고에 쓸 덩어리 이름. 날짜가 여럿이면 "첫 날~끝 날". */
export function dayLabel(chunk: DayChunk): string {
  const dates: string[] = [];
  for (const line of chunk.body.split("\n")) {
    const d = headerDate(line);
    if (d !== null && !dates.some((x) => dayKey(x) === dayKey(d))) dates.push(d);
  }
  if (dates.length === 0) return chunk.header ?? "일부";
  return dates.length === 1 ? dates[0] : `${dates[0]}~${dates[dates.length - 1]}`;
}
