import { DISPLAY_UI, type DisplayKind } from "@/lib/ui";

// 색 점 + 판정 글자. 색만으로 구분하지 않도록 글자를 항상 같이 쓴다.
// verdict는 판정 4가지에 화면용 "area"(거리·지역)를 더한 표시 종류다.
export default function StatusDot({ verdict }: { verdict: DisplayKind }) {
  const ui = DISPLAY_UI[verdict];
  return (
    <span className={`inline-flex items-center gap-2 font-bold ${ui.text}`}>
      <span
        aria-hidden
        className={`inline-block h-4 w-4 shrink-0 rounded-full ${ui.dot}`}
      />
      {ui.label}
    </span>
  );
}
