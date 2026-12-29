import { requestAdmin } from "../permissions";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { invoke } from "@tauri-apps/api/core";
import { Activity, ChevronRight, Globe2, Pencil, Power, Radio, Send, ShieldCheck, Sparkles } from "lucide-react";
import "./Home.css";
import { useLanguage } from "../i18n/translations";
import SpaceGlobe3D from "../components/SpaceGlobe3D";
import NetworkTelemetry from "../components/NetworkTelemetry";

import { Flag, type VpnServer } from "./VpnPage";
import type { DpiStrategy } from "./DpiPage";
type Props = {
  active: boolean;
  motionBlur: number;
  onVpn: () => void;
  onVpnToggle: () => void;
  vpnConnected: boolean;
  isConnecting: boolean;
  vpnMode: "tun" | "proxy";
  onModeChange: (mode: "tun" | "proxy") => void;
  changingMode: boolean;
  tgPort: number;
  onTg: () => void;
  onDpi: () => void;
  vpnServer: VpnServer | null;
  dpiStrategies: DpiStrategy[];
  onDpiStrategiesChange: (items: DpiStrategy[]) => void;
  activeDpiId: string;
  onActiveDpiChange: (id: string) => void;
  dpiEnabled: boolean;
  onDpiEnabledChange: (enabled: boolean) => void;
  tgEnabled: boolean;
  onTgEnabledChange: (enabled: boolean) => void
};

export default function HomePage({ active, motionBlur, onVpn, onVpnToggle, vpnConnected: connected, isConnecting, vpnMode, onModeChange, changingMode, tgPort, onTg, onDpi, vpnServer, dpiStrategies, onDpiStrategiesChange, activeDpiId, onActiveDpiChange, dpiEnabled: dpi, onDpiEnabledChange, tgEnabled: telegram, onTgEnabledChange }: Props) {
  const { t } = useLanguage();
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [drawer, setDrawer] = useState(false);
  const [drawerMounted, setDrawerMounted] = useState(false);
  const [drawerVisible, setDrawerVisible] = useState(false);
  const [dpiState, setDpiState] = useState<{ running: boolean; preset: string | null; services_ok: number; services_total: number; has_configured_dpi: boolean; last_zapret_enabled: boolean; last_byedpi_enabled: boolean; selected_preset: string | null } | null>(null);
  const dpiPollPausedUntil = useRef(0);
  const [dpiSetupModal, setDpiSetupModal] = useState(false);
  useEffect(() => {
    let mounted = true;
    const refresh = async () => { if (Date.now() < dpiPollPausedUntil.current) return; try { const state = await invoke<{ running: boolean; preset: string | null; services_ok: number; services_total: number; has_configured_dpi: boolean; last_zapret_enabled: boolean; last_byedpi_enabled: boolean; selected_preset: string | null }>("get_dpi_state"); if (mounted && Date.now() >= dpiPollPausedUntil.current) setDpiState(state); } catch { if (mounted && Date.now() >= dpiPollPausedUntil.current) setDpiState(null); } };
    const onDpiToggle = () => { dpiPollPausedUntil.current = Date.now() + 2000; };
    window.addEventListener("altfy-dpi-toggle", onDpiToggle);
    void refresh();
    const timer = window.setInterval(refresh, 2000);
    return () => { mounted = false; window.clearInterval(timer); window.removeEventListener("altfy-dpi-toggle", onDpiToggle); };
  }, []);

  useEffect(() => {
    if (drawer) {
      setDrawerMounted(true);
      let secondFrame = 0;
      const frame = requestAnimationFrame(() => { secondFrame = requestAnimationFrame(() => setDrawerVisible(true)); });
      return () => { cancelAnimationFrame(frame); cancelAnimationFrame(secondFrame); };
    }
    setDrawerVisible(false);
    const timeout = window.setTimeout(() => setDrawerMounted(false), 300);
    return () => window.clearTimeout(timeout);
  }, [drawer]);
  const presets: DpiStrategy[] = dpiStrategies.length ? dpiStrategies : [
    { id: "zapret", name: "Способ 1", engine: "Zapret", ping: 0, services: 0, args: "" },
    { id: "zapret-alt", name: "Способ 2", engine: "Zapret Alt", ping: 0, services: 0, args: "" },
    { id: "byedpi", name: "Способ 3", engine: "ByeDPI", ping: 0, services: 0, args: "" },
  ];
  const selected = Math.max(0, presets.findIndex((strategy) => strategy.id === activeDpiId));
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");

  useEffect(() => {
    if (!connected) { setStartedAt(null); setSeconds(0); return; }
    setStartedAt(value => value ?? Date.now());
  }, [connected]);

  useEffect(() => {
    if (startedAt === null) return;
    const update = () => setSeconds(Math.floor((Date.now() - startedAt) / 1000));
    update();
    const interval = window.setInterval(update, 1000);
    return () => window.clearInterval(interval);
  }, [startedAt]);

  const toggleDpi = async () => {
    if (!dpi && !dpiState?.has_configured_dpi) { setDpiSetupModal(true); return; }
    if (!dpi && dpiState?.last_zapret_enabled) {
      try {
        if (!await requestAdmin("Zapret", t)) return;
      } catch (error) {
        window.dispatchEvent(new CustomEvent("altfy-toast", { detail: String(error) }));
        return;
      }
    }
    dpiPollPausedUntil.current = Date.now() + 2000;
    onDpiEnabledChange(!dpi);
    setDpiState(current => current ? { ...current, running: !dpi } : current);
    try { await invoke("set_dpi_enabled", { enabled: !dpi }); }
    catch (error) { onDpiEnabledChange(dpi); setDpiState(current => current ? { ...current, running: dpi } : current); window.dispatchEvent(new CustomEvent("altfy-toast", { detail: String(error) })); }
  };
  const time = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map((part) => String(part).padStart(2, "0")).join(":");
  const saveName = () => {
    const value = name.trim();
    if (value) {
      if (dpiStrategies.length) {
        const updated = dpiStrategies.map((item) => item.id === activeDpiId ? { ...item, name: value } : item);
        onDpiStrategiesChange(updated);
      } else onDpiStrategiesChange(presets.map((item, index) => index === selected ? { ...item, name: value } : item));
    }
    setEditing(false);
  };

  const strategy = presets[selected];
  const runningPreset = dpi && dpiState?.preset;
  const strategyName = runningPreset || (dpiStrategies.length || selected > 0 ? strategy.name : dpiState?.selected_preset || t("Не настроено"));
  const strategyPing = strategyName === strategy.name && dpiStrategies.length
    ? strategy.ping
    : dpiStrategies.find(item => item.name === strategyName)?.ping;
  const ping = (value?: number) => value && value > 0 ? `${value} ${t("мс")}` : "—";
  const validPort = Number.isInteger(tgPort) && tgPort > 0 && tgPort <= 65535;

  return <>
    <div className="dashboard">
      <section className="connection">
        <div className="power-stage">
          <SpaceGlobe3D motionBlur={motionBlur} />
          <div className="power-halo relative z-20 rounded-full p-6 backdrop-blur-[1px]">
            <button className={`power-button ${connected ? "connected" : ""} ${isConnecting ? "connecting" : ""}`}
              onClick={onVpnToggle} disabled={isConnecting || changingMode} aria-pressed={connected}
              aria-label={isConnecting ? t("Подключение...") : connected ? t("Отключить") : t("Подключить")}>
              <Power size={54} strokeWidth={1.6} />
            </button>
          </div>
        </div>
        <h1 aria-live="polite">{isConnecting ? t("Подключение...") : connected ? t("Подключено") : t("Отключено")}</h1>
        <div className="session-time font-mono tabular-nums" role="timer">{time}</div>
        <div className="mode-switch" role="group" aria-label={t("Режим работы")}>
          <span aria-hidden="true" className="mode-indicator transition-all duration-300 ease-out"
            style={{ transform: vpnMode === "proxy" ? "translateX(calc(100% + 4px))" : "translateX(0)" }} />
          {(["tun", "proxy"] as const).map(mode =>
            <button key={mode} aria-pressed={vpnMode === mode} disabled={changingMode || isConnecting}
              onClick={() => onModeChange(mode)}>{mode === "tun" ? "TUN" : "Proxy"}</button>)}
        </div>
      </section>

      <section className="services" aria-label={t("ВАШИ СЕРВИСЫ")}>
        <button className="card server-card" onClick={onVpn}>
          {vpnServer ? <Flag flag={vpnServer.flag} name={vpnServer.name} /> : <span className="icon-box"><Globe2 size={25} /></span>}
          <span className="server-copy">
            <small>{t("VPN Сервер")}</small>
            <strong className="truncate" title={vpnServer?.name}>{vpnServer?.name || t("Выберите сервер")}</strong>
          </span>
          <span className="latency" title={t("Пинг")}><Activity size={15} />{ping(vpnServer?.ping)}</span>
          <ChevronRight size={19} />
        </button>

        <article className="card service-card">
          <div className="service-top">
            <span className="icon-box"><ShieldCheck size={21} /></span>
            <button className={`switch ${dpi ? "on" : ""}`} role="switch" aria-checked={dpi}
              aria-label={t("DPI Обход")} onClick={() => void toggleDpi()}><span /></button>
          </div>
          <h2><button onClick={onDpi}>{t("DPI Обход")}</button></h2>
          <div className="strategy-row !rounded-lg overflow-hidden" role="group" aria-label={t("Стратегия DPI")}>
            <button className="strategy-select !rounded-l-lg !rounded-r-none" onClick={() => setDrawer(true)} title={t("Выбрать стратегию")} aria-haspopup="dialog" aria-expanded={drawer}>
              <span className="truncate" title={strategyName}>{strategyName}</span><ChevronRight size={15} />
            </button>
            <button className="edit-button !rounded-l-none !rounded-r-lg" aria-label={t("Переименовать стратегию")}
              onClick={() => { setName(strategy.name); setEditing(true); }}><Pencil size={13} /></button>
          </div>
          <div className="service-detail latency"><Activity size={14} />{t("Пинг")} · {ping(strategyPing)}</div>
        </article>

        <article className="card service-card">
          <div className="service-top">
            <span className="icon-box"><Send size={20} /></span>
            <button className={`switch ${telegram ? "on" : ""}`} role="switch" aria-checked={telegram}
              aria-label="Telegram Proxy" onClick={() => onTgEnabledChange(!telegram)}><span /></button>
          </div>
          <h2><button onClick={onTg}>Telegram Proxy</button></h2>
          <p>{telegram ? t("Прокси включён") : t("Прокси выключен")}</p>
          <div className="service-detail"><Radio size={14} />{t("Порт")} · {validPort ? tgPort : "—"}</div>
        </article>
        <NetworkTelemetry active={active} mode={vpnMode} connected={connected}
          pending={isConnecting || (changingMode && connected)} serverId={vpnServer?.id} />
      </section>
    </div>
    {drawerMounted &&
      <div className="overlay" onClick={() => setDrawer(false)}
        style={{ opacity: drawerVisible ? 1 : 0, pointerEvents: drawerVisible ? "auto" : "none", transition: "opacity 300ms ease-out" }}>
        <div className="drawer" role="dialog" aria-modal="true" aria-label={t("Выбрать стратегию")} onClick={e => e.stopPropagation()}
          style={{ transform: drawerVisible ? "scale(1)" : "scale(.98)", transition: "transform 200ms ease-out" }}>
          <div className="dialog-heading">
            <div><h2>{t("Стратегия DPI")}</h2><p>{t("Выберите способ обхода")}</p></div>
            <button className="close-button" onClick={() => setDrawer(false)} aria-label={t("Закрыть")}>×</button>
          </div>
          <button className="strategy-option" onClick={() => { onActiveDpiChange(presets[0].id); setDrawer(false); }}>
            <Sparkles size={16} /> {t("Автоподбор лучшего способа")}
          </button>
          {presets.map(item =>
            <button key={item.id} className="strategy-option" onClick={() => { onActiveDpiChange(item.id); setDrawer(false); }}>
              <span>{item.name} · {item.engine}
                {dpiStrategies.length > 0 && <small className="block">{ping(item.ping)} · {item.services}/{dpiState?.services_total || 12}</small>}
              </span>
              <span className={`radio ${activeDpiId === item.id ? "selected" : ""}`} />
            </button>
          )}
        </div>
      </div>}
    {dpiSetupModal && createPortal(<div className="overlay fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm" onClick={() => setDpiSetupModal(false)}><div className="dialog w-full max-w-[380px] rounded-3xl" role="dialog" aria-modal="true" onClick={event => event.stopPropagation()}><h2>{t("Настройка DPI Обхода")}</h2><p>{t("Сначала настройте обход или проведите тест стратегий")}</p><div className="dialog-actions"><button type="button" onClick={() => setDpiSetupModal(false)}>{t("Отмена")}</button><button type="button" className="primary-action" onClick={() => { setDpiSetupModal(false); onDpi(); }}>{t("Проверить способы")}</button></div></div></div>, document.body)}
    {editing && <div className="overlay fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm" onClick={() => setEditing(false)}><form className="dialog w-full max-w-[380px] max-h-[82vh] overflow-y-auto rounded-3xl" role="dialog" aria-modal="true" aria-label="Переименовать стратегию" onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); saveName(); }}><h2>{t("Название стратегии")}</h2><input autoFocus value={name} maxLength={40} onChange={(e) => setName(e.target.value)} /><div className="dialog-actions"><button type="button" onClick={() => setEditing(false)}>{t("Отмена")}</button><button type="submit" className="primary-action">{t("Сохранить")}</button></div></form></div>}
  </>;
}
