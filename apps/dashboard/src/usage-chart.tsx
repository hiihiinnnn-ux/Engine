import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { Language } from "./copy";

type Point = { day: string; height: number; description: string };

export function UsageChart({
  label,
  locale,
  points,
}: {
  label: string;
  locale: Language;
  points: Point[];
}) {
  const bars = useRef<HTMLDivElement>(null);
  const [cursor, setCursor] = useState(0);
  const [hover, setHover] = useState<number>();
  const [focus, setFocus] = useState<number>();
  const [selected, setSelected] = useState<number>();
  const active = hover ?? focus ?? selected;
  const tooltip = active === undefined ? undefined : points[active];
  useEffect(() => {
    if (selected === undefined) return;
    function dismiss(event: PointerEvent) {
      if (
        event.target instanceof Node &&
        !bars.current?.contains(event.target)
      ) {
        setSelected(undefined);
      }
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [selected]);

  function move(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key === "Escape") {
      setHover(undefined);
      setFocus(undefined);
      setSelected(undefined);
      return;
    }
    const right = locale === "ar" ? -1 : 1;
    const destinations: Record<string, number> = {
      ArrowRight: index + right,
      ArrowLeft: index - right,
      Home: 0,
      End: points.length - 1,
    };
    const next = destinations[event.key];
    if (typeof next !== "number") return;
    event.preventDefault();
    bars.current
      ?.querySelectorAll("button")
      [Math.max(0, Math.min(next, points.length - 1))]?.focus();
  }

  return (
    <div className="chart-plot">
      <div className="bars" role="group" aria-label={label} ref={bars}>
        {points.map((point, index) => (
          <button
            type="button"
            className="bar-item"
            key={point.day}
            tabIndex={cursor === index ? 0 : -1}
            aria-label={point.description}
            aria-pressed={selected === index}
            data-highlighted={active === index}
            onPointerEnter={(event) => {
              if (event.pointerType === "mouse") setHover(index);
            }}
            onPointerLeave={() => setHover(undefined)}
            onFocus={(event) => {
              setCursor(index);
              if (event.currentTarget.matches(":focus-visible"))
                setFocus(index);
            }}
            onBlur={() => {
              setFocus(undefined);
              setSelected(undefined);
            }}
            onClick={() => setSelected(selected === index ? undefined : index)}
            onKeyDown={(event) => move(event, index)}
          >
            <span className="bar-track" aria-hidden="true">
              <span className="bar" style={{ height: point.height + "%" }} />
            </span>
            <time dateTime={point.day} dir="ltr">
              {point.day.slice(5)}
            </time>
          </button>
        ))}
      </div>
      {tooltip && (
        <span className="chart-tooltip" aria-hidden="true">
          {tooltip.description}
        </span>
      )}
    </div>
  );
}
