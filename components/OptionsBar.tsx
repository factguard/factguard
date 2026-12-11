"use client";

// X2 옵션 바: 여유·걷기를 바꾸면 같은 일정으로 prefs만 바꿔 다시 검사한다.
import { BUFFER_OPTIONS, WALK_OPTIONS, type ChosenPrefs } from "@/lib/ui";

type Props = {
  value: ChosenPrefs;
  disabled: boolean;
  onChange: (next: ChosenPrefs) => void;
};

function Group<K extends keyof ChosenPrefs>({
  name,
  field,
  options,
  value,
  disabled,
  onChange,
}: {
  name: string;
  field: K;
  options: { value: ChosenPrefs[K]; label: string; hint: string }[];
  value: ChosenPrefs;
  disabled: boolean;
  onChange: (next: ChosenPrefs) => void;
}) {
  return (
    <fieldset className="flex flex-wrap items-center gap-2">
      <legend className="sr-only">{name}</legend>
      <span aria-hidden="true" className="mr-1 font-semibold">
        {name}
      </span>
      {options.map((o) => {
        const on = value[field] === o.value;
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            disabled={disabled}
            onClick={() => !on && onChange({ ...value, [field]: o.value })}
            className={`rounded-full border px-3 py-1 text-base disabled:opacity-60 ${
              on
                ? "border-zinc-900 bg-zinc-900 text-white"
                : "border-zinc-400 bg-white hover:bg-zinc-100"
            }`}
          >
            {o.label}{" "}
            <span className={on ? "text-zinc-300" : "text-zinc-500"}>
              {o.hint}
            </span>
          </button>
        );
      })}
    </fieldset>
  );
}

export default function OptionsBar({ value, disabled, onChange }: Props) {
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border border-zinc-200 bg-white px-4 py-3">
      <Group
        name="여유"
        field="buffer"
        options={BUFFER_OPTIONS}
        value={value}
        disabled={disabled}
        onChange={onChange}
      />
      <Group
        name="걷기"
        field="walking"
        options={WALK_OPTIONS}
        value={value}
        disabled={disabled}
        onChange={onChange}
      />
    </div>
  );
}
