import { useRef, useState, type PointerEvent } from "react";
import { CircleHelp, Home, LockKeyhole, Send, ShieldCheck } from "lucide-react";
import { useLanguage } from "../i18n/translations";

export const tabs = [
  { id: "home", label: "Главная", icon: Home },
  { id: "vpn", label: "VPN", icon: LockKeyhole },
  { id: "dpi", label: "DPI", icon: ShieldCheck },
  { id: "tg", label: "TG-WS", icon: Send },
  { id: "info", label: "Инфо", icon: CircleHelp },
] as const;

export type Tab = typeof tabs[number]["id"];

type Props = { tab: Tab; onChange: (tab: Tab) => void };

export default function LiquidNavBar({ tab, onChange }: Props) {
  const { t } = useLanguage();
  const selected = tabs.findIndex((item) => item.id === tab);
  const pointer = useRef<number | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const positionFromEvent = (event: PointerEvent<HTMLElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(tabs.length - 1, (event.clientX - bounds.left) / bounds.width * tabs.length - 0.5));
  };

  return <nav className="navigation" aria-label={t("Основная навигация", "Main navigation")}
    onPointerDown={(event) => {
      if (event.button !== 0 || pointer.current !== null) return;
      pointer.current = event.pointerId;
      event.currentTarget.setPointerCapture(event.pointerId);
      setDrag(positionFromEvent(event));
    }}
    onPointerMove={(event) => { if (pointer.current === event.pointerId) setDrag(positionFromEvent(event)); }}
    onPointerUp={(event) => {
      if (pointer.current !== event.pointerId) return;
      const index = Math.round(positionFromEvent(event));
      pointer.current = null;
      setDrag(null);
      onChange(tabs[index].id);
    }}
    onPointerCancel={(event) => { if (pointer.current === event.pointerId) { pointer.current = null; setDrag(null); } }}
    onLostPointerCapture={(event) => { if (pointer.current === event.pointerId) { pointer.current = null; setDrag(null); } }}>
    <div className="nav-indicator" data-dragging={drag !== null} aria-hidden="true" style={{ transform: `translateX(${(drag ?? selected) * 100}%)` }} />
    {tabs.map(({ id, label, icon: Icon }) => (
      <button key={id} type="button" className="nav-item" aria-current={tab === id ? "page" : undefined}
        onClick={event => { if (event.detail === 0) onChange(id); }}>
        <Icon size={16} strokeWidth={1.8} />
        {t(label)}
      </button>
    ))}
  </nav>;
}
