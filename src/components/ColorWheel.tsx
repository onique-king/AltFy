import { useState, type PointerEvent } from "react";
import { useLanguage } from "../i18n/translations";

type HSV = { h: number; s: number; v: number };

function fromHex(hex: string): HSV {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  const v = Math.max(r, g, b);
  const delta = v - Math.min(r, g, b);
  const sector = !delta ? 0 : v === r ? (g - b) / delta
    : v === g ? 2 + (b - r) / delta : 4 + (r - g) / delta;
  return { h: (sector * 60 + 360) % 360, s: v ? delta / v : 0, v };
}

function toHex({ h, s, v }: HSV) {
  const channel = (offset: number) => {
    const k = (offset + h / 60) % 6;
    const level = v * (1 - s * Math.max(0, Math.min(k, 4 - k, 1)));
    return Math.round(level * 255).toString(16).padStart(2, "0");
  };
  return ("#" + channel(5) + channel(3) + channel(1)).toUpperCase();
}

export default function ColorWheel({ color, onChange }: { color: string; onChange: (hex: string) => void }) {
  const { t } = useLanguage();
  // Keep the hue and saturation even when the value slider reaches black.
  const [hsv, setHsv] = useState(() => fromHex(color));
  const { h, s, v } = hsv;
  const angle = h * Math.PI / 180;
  const update = (patch: Partial<HSV>) => {
    const next = { ...hsv, ...patch };
    setHsv(next);
    onChange(toHex(next));
  };
  const pick = (event: PointerEvent<HTMLDivElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = 2 * (event.clientX - bounds.left) / bounds.width - 1;
    const y = 2 * (event.clientY - bounds.top) / bounds.height - 1;
    update({ h: (Math.atan2(y, x) * 180 / Math.PI + 360) % 360, s: Math.min(1, Math.hypot(x, y)) });
  };
  return <div className="color-controls">
    <div className="color-wheel" aria-hidden="true"
      onPointerDown={event => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        pick(event);
      }}
      onPointerMove={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) pick(event); }}>
      <div style={{ opacity: 1 - v }} />
      <i style={{ left: `${50 + 50 * s * Math.cos(angle)}%`, top: `${50 + 50 * s * Math.sin(angle)}%` }} />
    </div>
    <div className="color-sliders">
      <label>{t("Оттенок")}<input type="range" max="360" value={h}
        style={{ background: "linear-gradient(to right, red, yellow, lime, cyan, blue, magenta, red)" }}
        onChange={event => update({ h: event.target.valueAsNumber })} /></label>
      <label>{t("Насыщенность")}<input type="range" max="100" value={s * 100}
        style={{ background: `linear-gradient(to right, white, hsl(${h} 100% 50%))` }}
        onChange={event => update({ s: event.target.valueAsNumber / 100 })} /></label>
      <label>{t("Яркость")}<input type="range" max="100" value={v * 100}
        style={{ background: `linear-gradient(to right, black, ${toHex({ h, s, v: 1 })})` }}
        onChange={event => update({ v: event.target.valueAsNumber / 100 })} /></label>
      <output>{color}</output>
    </div>
  </div>;
}
