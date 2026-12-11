import type { Segment } from "@/lib/types";
import {
  evidenceItems,
  evidenceSummary,
  evidenceTitle,
  noteText,
} from "@/lib/ui";

// 구간을 누르면 아래로 펼쳐지는 근거. 판정을 다시 계산하지 않고 받은 값만 보여 준다.
export default function EvidencePanel({
  segment,
  id,
}: {
  segment: Segment;
  id: string;
}) {
  const summary = evidenceSummary(segment);
  const items = evidenceItems(segment);
  const notes = (segment.notes ?? [])
    .map(noteText)
    .filter((n): n is string => n !== null);

  return (
    <div
      id={id}
      className="mt-2 flex flex-col gap-2 rounded-lg border border-zinc-200 bg-white px-4 py-3"
    >
      <p className="font-semibold">{evidenceTitle(segment)}</p>
      {summary && <p className="break-words text-zinc-800">{summary}</p>}

      {items.length > 0 ? (
        <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1">
          {items.map((item) => (
            <div key={item.label} className="contents">
              <dt className="text-zinc-600">{item.label}</dt>
              <dd className="break-words">
                {item.href ? (
                  <a
                    href={item.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-800 underline underline-offset-2"
                  >
                    {item.value} (새 탭)
                  </a>
                ) : (
                  item.value
                )}
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="text-zinc-700">
          공식 데이터에서 이 장소의 근거를 찾지 못했습니다.
        </p>
      )}

      {notes.length > 0 && (
        <ul className="list-disc pl-6 text-zinc-800">
          {notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
