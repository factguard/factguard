import { SOURCE_LINE } from "@/lib/ui";

// 일정 글을 읽을 때 생긴 경고(노란 상자). 경고가 없으면 아무것도 그리지 않는다.
export default function Warnings({ warnings }: { warnings: string[] }) {
  if (warnings.length === 0) return null;
  return (
    <div
      role="note"
      className="flex flex-col gap-1 rounded-xl border border-yellow-400 bg-yellow-50 px-4 py-3"
    >
      <p className="font-semibold text-yellow-900">
        일정 글을 읽으며 확인할 점
      </p>
      <ul className="list-disc pl-6 text-yellow-900">
        {warnings.map((w, i) => (
          <li key={i}>{w}</li>
        ))}
      </ul>
    </div>
  );
}

// 결과 맨 아래: 안내 문구와 출처 줄
export function SourceNote({ disclaimer }: { disclaimer: string }) {
  return (
    <footer className="flex flex-col gap-1 text-zinc-600">
      <p>{disclaimer}</p>
      <p>{SOURCE_LINE}</p>
    </footer>
  );
}
