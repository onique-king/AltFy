import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Activity, AppWindow, Power, Send, Shield, X } from "lucide-react";
import AltFyWordmark from "./components/AltFyWordmark";
import { useLanguage } from "./i18n/translations";
import type { AppSettings } from "./settings";
import "./Tray.css";

type Action = "vpn" | "ping" | "dpi" | "tg";
type Status = {
  id?: string; name?: string; ping?: number;
  vpn: boolean; busy: boolean; dpi: boolean; tg: boolean; tgPending: boolean; dark: boolean;
};

// Keep service operations in the main window, including its startup and restore logic.
export function useTray(status: Status, prefs: AppSettings, run: (action: Action) => Promise<void>) {
  const channel = useRef<BroadcastChannel | null>(null);
  const snapshot = JSON.stringify(status);
  useEffect(() => {
    const bus = new BroadcastChannel("altfy-tray");
    channel.current = bus;
    return () => bus.close();
  }, []);
  useEffect(() => {
    const bus = channel.current!;
    const root = document.documentElement;
    const publish = () => bus.postMessage({
      status, accent: prefs.accent, font: prefs.font, style: root.style.cssText,
    });
    bus.onmessage = async ({ data }) => {
      if (data === "sync") return publish();
      try {
        await run(data);
        bus.postMessage({ done: data });
      } catch {
        bus.postMessage({ done: data, failed: true });
      }
    };
  });
  useEffect(() => {
    channel.current!.onmessage?.(new MessageEvent("message", { data: "sync" }));
  }, [snapshot, prefs]);
}

export default function Tray() {
  const { t } = useLanguage();
  const channel = useRef<BroadcastChannel | null>(null);
  const [state, setState] = useState<Status>();
  const [pending, setPending] = useState<Partial<Record<Action, boolean>>>({});
  const [failed, setFailed] = useState(false);
  const windowAction = (action: string) => invoke("tray_action", { action });
  useEffect(() => {
    const bus = new BroadcastChannel("altfy-tray");
    channel.current = bus;
    const root = document.documentElement;
    root.classList.add("tray-window");
    bus.onmessage = ({ data }) => {
      if (data.done) {
        setPending(old => ({ ...old, [data.done]: false }));
        setFailed(!!data.failed);
        return;
      }
      root.classList.toggle("dark", data.status.dark);
      root.dataset.accent = data.accent;
      root.dataset.font = data.font;
      root.style.cssText = data.style;
      setState(data.status);
    };
    const sync = () => bus.postMessage("sync");
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") void windowAction("hide");
    };
    sync();
    window.addEventListener("focus", sync);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("focus", sync);
      window.removeEventListener("keydown", escape);
      bus.close();
    };
  }, []);
  const send = (action: Action) => {
    setFailed(false);
    setPending(old => ({ ...old, [action]: true }));
    channel.current?.postMessage(action);
  };
  return <main className="tray-panel">
    <div className="tray-line"><AltFyWordmark />
      <small>{failed ? t("Ошибка", "Error") : !state || state.busy || pending.vpn ? "…" :
        state.vpn ? t("Подключено", "Connected") : t("Отключено", "Disconnected")}</small>
    </div>
    <section>
      <div className="tray-line">
        <strong className="truncate" title={state?.name}>{state?.name || t("Нет сервера", "No server")}</strong>
        <button disabled={!state?.id || pending.ping} onClick={() => send("ping")} title={t("Проверить пинг", "Check ping")}>
          <Activity size={15} />{pending.ping ? "…" : state?.ping && state.ping > 0 ? state.ping + " ms" : state?.ping === -1 ? "— ms" : t("Пинг", "Ping")}
        </button>
      </div>
      <button className="tray-vpn" disabled={!state?.vpn || state.busy || pending.vpn} onClick={() => send("vpn")}>
        <Power size={16} />{state?.vpn || pending.vpn ? t("Отключить VPN", "Disconnect VPN") : t("VPN выключен", "VPN off")}
      </button>
    </section>
    {(["dpi", "tg"] as const).map(key => <button key={key} className="tray-service" role="switch"
      aria-checked={!!state?.[key]} disabled={!state || pending[key] || (key === "tg" && state.tgPending)}
      onClick={() => send(key)}>
      {key === "dpi" ? <Shield size={17} /> : <Send size={17} />}
      {key === "dpi" ? t("DPI Обход", "DPI bypass") : "TG-WS"}
      <span className={state?.[key] ? "switch on" : "switch"}><span /></span>
    </button>)}
    <footer>
      <button onClick={() => windowAction("open")}><AppWindow size={16} />{t("Развернуть приложение", "Open app")}</button>
      <button onClick={() => windowAction("exit")}><X size={16} />{t("Выйти полностью", "Quit AltFy")}</button>
    </footer>
  </main>;
}
