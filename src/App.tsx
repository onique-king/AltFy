import { useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Moon, Settings, Sun } from "lucide-react";
import LiquidNavBar, { type Tab } from "./components/LiquidNavBar";
import HomePage from "./pages/HomePage";
import DpiPage, { type DpiStrategy } from "./pages/DpiPage";
import TgProxyPage, { loadTgConfig } from "./pages/TgProxyPage";
import InfoPage from "./pages/InfoPage";
import VpnPage, { type VpnServer } from "./pages/VpnPage";
import SettingsModal from "./components/SettingsModal";
import NetworkBackground from "./components/NetworkBackground";
import { useLanguage } from "./i18n/translations";
import { themes, useAppSettings, type AppSettings } from "./settings";
import "@fontsource-variable/inter";
import "@fontsource-variable/noto-sans-sc";
import "@fontsource-variable/jetbrains-mono";
import "./index.css";

// Keep the sky fixed across status updates and tab changes.
const stars = Array.from({ length: 340 }, (_, i) => {
  const size = .8 + Math.random() ** 3 * 1.6;
  const twinkle = Math.random() < .22;
  return <i key={i} className={twinkle ? "twinkle" : undefined} style={{
    left: `${Math.random() * 100}%`,
    top: `${Math.random() * 100}%`,
    width: size, height: size,
    opacity: .05 + Math.random() * .2,
    animationDelay: twinkle ? `${-Math.random() * 16}s` : undefined,
  }} />;
});

export default function App() {
  useEffect(() => {
    const preventContextMenu = (event: MouseEvent) => event.preventDefault();
    window.addEventListener("contextmenu", preventContextMenu, true);
    return () => window.removeEventListener("contextmenu", preventContextMenu, true);
  }, []);

  const { t } = useLanguage();
  const [tab, setTab] = useState<Tab>("home");
  const [vpnOpened, setVpnOpened] = useState(false);
  useEffect(() => { if (tab === "vpn") setVpnOpened(true); }, [tab]);
  const { settings: prefs, saveSettings, ready, flushSettings } = useAppSettings();
  const updateSettings = (next: AppSettings) => void saveSettings(next).catch(error =>
    window.dispatchEvent(new CustomEvent("altfy-toast", { detail: String(error) })));
  const [systemDark, setSystemDark] = useState(() => window.matchMedia("(prefers-color-scheme: dark)").matches);
  useEffect(() => {
    const system = window.matchMedia("(prefers-color-scheme: dark)");
    const sync = () => setSystemDark(system.matches);
    system.addEventListener("change", sync);
    return () => system.removeEventListener("change", sync);
  }, []);
  const dark = prefs.theme === "dark" || (prefs.theme === "system" && systemDark);
  const ThemeIcon = dark ? Moon : Sun;
  const nextTheme = dark ? "light" : "dark";
  const themeLabel = `${t("Тема")} · ${t(themes[dark ? "dark" : "light"])} → ${t(themes[nextTheme])}`;
  const [settings, setSettings] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [vpnServer, setVpnServer] = useState<VpnServer | null>(() => { try { const saved = localStorage.getItem("altfy-selected-vpn"); return saved ? JSON.parse(saved) : null; } catch { return null; } });
  const [vpnConnected, setVpnConnected] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const vpnConnecting = useRef(false);
  const vpnPollPausedUntil = useRef(0);
  const dpiPollPausedUntil = useRef(0);
  const [tgPort, setTgPort] = useState(1443);
  const [changingMode, setChangingMode] = useState(false);
  const [dpiStrategies, setDpiStrategies] = useState<DpiStrategy[]>(() => { try { const saved = localStorage.getItem("altfy-dpi-strategies"); return saved ? JSON.parse(saved) : []; } catch { return []; } });
  const [activeDpiId, setActiveDpiId] = useState(() => { try { return localStorage.getItem("altfy-active-dpi") || "zapret"; } catch { return "zapret"; } });
  const [dpiAutoSelect, setDpiAutoSelect] = useState(() => { try { return localStorage.getItem("altfy-dpi-auto") === "true"; } catch { return false; } });
  useEffect(() => { try { localStorage.setItem("altfy-dpi-auto", String(dpiAutoSelect)); } catch { /* Storage may be unavailable. */ } }, [dpiAutoSelect]);
  const [dpiEnabled, setDpiEnabled] = useState(() => { try { return localStorage.getItem("altfy-dpi-enabled") === "true"; } catch { return false; } });
  const changeDpiEnabled = (enabled: boolean) => { dpiPollPausedUntil.current = Date.now() + 2000; setDpiEnabled(enabled); window.dispatchEvent(new Event("altfy-dpi-toggle")); };
  useEffect(() => {
    let mounted = true;
    const refresh = async () => { if (Date.now() < dpiPollPausedUntil.current) return; try { const state = await invoke<{ running: boolean }>("get_dpi_state"); if (mounted && Date.now() >= dpiPollPausedUntil.current) setDpiEnabled(state.running); } catch { /* Backend unavailable in browser preview. */ } };
    void refresh();
    const timer = window.setInterval(refresh, 2000);
    return () => { mounted = false; window.clearInterval(timer); };
  }, []);
  const [tgEnabled, setTgEnabled] = useState(false);
  const [toast, setToast] = useState<{ id: number; message: string } | null>(null);
  const tgBusy = useRef(false);
  const [tgPending, setTgPending] = useState(false);
  useEffect(() => {
    const show = (event: Event) => setToast({ id: Date.now() + Math.random(), message: (event as CustomEvent<string>).detail });
    window.addEventListener("altfy-toast", show);
    let unlisten: (() => void) | undefined;
    if (isTauri()) void listen<string>("altfy-toast", event => setToast({ id: Date.now() + Math.random(), message: event.payload })).then(stop => { unlisten = stop; });
    return () => { window.removeEventListener("altfy-toast", show); unlisten?.(); };
  }, []);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    let mounted = true;
    const refresh = async () => {
      if (tgBusy.current) return;
      try {
        const running = await invoke<boolean>("get_tg_proxy_status");
        if (mounted && !tgBusy.current) setTgEnabled(running);
      } catch { if (mounted && !tgBusy.current) setTgEnabled(false); }
    };
    void refresh();
    const timer = window.setInterval(refresh, 2000);
    return () => { mounted = false; window.clearInterval(timer); };
  }, []);
  const changeTgEnabled = async (enabled: boolean) => {
    if (tgBusy.current) return false;
    tgBusy.current = true;
    setTgPending(true);
    try {
      if (enabled) {
        const config = await loadTgConfig();
        if (!Number.isInteger(config.port) || config.port < 1 || config.port > 65535) throw new Error("Недопустимый порт прокси");
        await invoke("start_tg_proxy", { config });
      } else await invoke("stop_tg_proxy");
      const running = await invoke<boolean>("get_tg_proxy_status");
      setTgEnabled(running);
      return running === enabled;
    } catch (error) {
      window.dispatchEvent(new CustomEvent("altfy-toast", { detail: String(error) }));
      try { setTgEnabled(await invoke<boolean>("get_tg_proxy_status")); } catch { setTgEnabled(false); }
      return false;
    } finally { tgBusy.current = false; setTgPending(false); }
  };
  useEffect(() => { try { if (vpnServer) localStorage.setItem("altfy-selected-vpn", JSON.stringify({ id: vpnServer.id, name: vpnServer.name, flag: vpnServer.flag, protocol: vpnServer.protocol, ping: vpnServer.ping })); else localStorage.removeItem("altfy-selected-vpn"); } catch { /* Storage may be unavailable. */ } }, [vpnServer]);
  useEffect(() => {
    let mounted = true;
    const refreshVpn = async () => {
      if (vpnConnecting.current || Date.now() < vpnPollPausedUntil.current) return;
      try {
        const connected = await invoke<boolean>("get_vpn_status");
        const blocked = !connected && await invoke<boolean>("kill_switch_active");
        if (mounted && Date.now() >= vpnPollPausedUntil.current) {
          setVpnConnected(connected);
          setBlocked(blocked);
        }
      } catch { /* Backend unavailable in browser preview. */ }
    };
    void refreshVpn();
    const timer = window.setInterval(refreshVpn, 1000);
    return () => { mounted = false; window.clearInterval(timer); };
  }, []);
  const changeVpnMode = async (mode: AppSettings["mode"], next?: AppSettings) => {
    if (changingMode || isConnecting) return;
    if (mode === prefs.mode) {
      if (next) updateSettings(next);
      return;
    }
    setChangingMode(true);
    vpnPollPausedUntil.current = Date.now() + 2000;
    try {
      await saveSettings(next ?? { ...prefs, mode });
      if (!vpnConnected || !vpnServer) return;
      await invoke("disconnect_vpn");
      const running = await invoke<boolean>("get_vpn_status");
      if (running) throw new Error("Не удалось отключить VPN для смены режима");
      await invoke("connect_vpn", { id: vpnServer.id });
      setVpnConnected(await invoke<boolean>("get_vpn_status"));
    } catch (error) {
      updateSettings(prefs);
      window.dispatchEvent(new CustomEvent("altfy-toast", { detail: String(error) }));
      try { setVpnConnected(await invoke<boolean>("get_vpn_status")); } catch { setVpnConnected(false); }
    } finally { setChangingMode(false); }
  };
  const toggleVpn = async () => {
    const previous = vpnConnected;
    if (vpnConnecting.current || changingMode) return;
    vpnPollPausedUntil.current = Date.now() + 2000;
    if (!previous && !vpnServer) { setTab("vpn"); window.dispatchEvent(new CustomEvent("altfy-toast", { detail: "Сначала выберите VPN-сервер" })); return; }
    if (previous) {
      setVpnConnected(false);
      try { await invoke("disconnect_vpn"); }
      catch (error) { setVpnConnected(true); window.dispatchEvent(new CustomEvent("altfy-toast", { detail: String(error) })); }
      return;
    }
    vpnConnecting.current = true;
    setIsConnecting(true);
    const startedAt = Date.now();
    try {
      await flushSettings();
      await invoke("connect_vpn", { id: vpnServer!.id });
      setVpnConnected(true);
    } catch (error) {
      setVpnConnected(false);
      window.dispatchEvent(new CustomEvent("altfy-toast", { detail: String(error) }));
    } finally {
      await new Promise(resolve => window.setTimeout(resolve, Math.max(0, 1200 - (Date.now() - startedAt))));
      vpnConnecting.current = false;
      setIsConnecting(false);
    }
  };
  useEffect(() => { try { localStorage.setItem("altfy-dpi-strategies", JSON.stringify(dpiStrategies)); } catch { /* Storage may be unavailable. */ } }, [dpiStrategies]);
  useEffect(() => { try { localStorage.setItem("altfy-active-dpi", activeDpiId); localStorage.setItem("altfy-dpi-enabled", String(dpiEnabled)); localStorage.setItem("altfy-tg-enabled", String(tgEnabled)); } catch { /* Storage may be unavailable. */ } }, [activeDpiId, dpiEnabled, tgEnabled]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setSettings(false); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const startupHandled = useRef(false);
  useEffect(() => {
    if (!ready || startupHandled.current) return;
    startupHandled.current = true;
    if (!isTauri() || vpnConnecting.current) return;
    const autoConnect = prefs.autoConnect;
    if (autoConnect) {
      vpnConnecting.current = true;
      setIsConnecting(true);
    }
    void (async () => {
      const server = await invoke<VpnServer | null>("initial_vpn_server", {
        autoConnect, fallback: vpnServer?.id ?? null,
      });
      setVpnServer(current => current?.id === vpnServer?.id ? server : current);
      if (!autoConnect || !server) return;
      await flushSettings();
      if (!await invoke<boolean>("get_vpn_status")) await invoke("connect_vpn", { id: server.id });
      setVpnConnected(true);
    })().catch(error => setToast({ id: Date.now(), message: String(error) })).finally(() => {
      if (autoConnect) {
        vpnConnecting.current = false;
        setIsConnecting(false);
      }
    });
  }, [ready]);

  if (!ready) return null;

  return <main id="app-root" className="app-shell">
    <div className="starfield" aria-hidden="true">{dark ? stars : <NetworkBackground />}</div>
    <header className="header h-12">
      <div className="logo">Alt<span>Fy</span></div>
      <LiquidNavBar tab={tab} onChange={setTab} />
      <div className="header-actions">
        <button className="header-button" onClick={() => setSettings(true)} aria-label={t("Настройки")} title={t("Настройки")}><Settings size={18} /></button>
        <button className="header-button" onClick={() => updateSettings({ ...prefs, theme: nextTheme })} title={themeLabel} aria-label={themeLabel}><ThemeIcon size={18} /></button>
      </div>
    </header>
    <div className="content">
      <div className="page home" hidden={tab !== "home"}>
        <HomePage active={tab === "home"}
          onVpn={() => setTab("vpn")} onDpi={() => setTab("dpi")}
          vpnServer={vpnServer} vpnConnected={vpnConnected} vpnMode={prefs.mode}
          onModeChange={changeVpnMode} changingMode={changingMode}
          tgPort={tgPort} onTg={() => setTab("tg")}
          onVpnToggle={() => void toggleVpn()}
          isConnecting={isConnecting}
          dpiStrategies={dpiStrategies} onDpiStrategiesChange={setDpiStrategies}
          activeDpiId={activeDpiId} onActiveDpiChange={setActiveDpiId}
          dpiEnabled={dpiEnabled} onDpiEnabledChange={changeDpiEnabled}
          tgEnabled={tgEnabled} onTgEnabledChange={changeTgEnabled}
        />
      </div>
      <div className="page vpn" hidden={tab !== "vpn"}>
        {(vpnOpened || tab === "vpn") && <VpnPage selectedId={vpnServer?.id || null} onSelect={setVpnServer} connected={vpnConnected}
          hideHwid={prefs.hideHwid} flushSettings={flushSettings}
          onAllowHwid={() => saveSettings({ ...prefs, hideHwid: false })}
          isConnecting={isConnecting || changingMode}
          onToggleConnection={() => void toggleVpn()}
        />}
      </div>
      <div className="page dpi" hidden={tab !== "dpi"}>
        <DpiPage onComponents={() => setTab("info")} strategies={dpiStrategies} onStrategiesChange={setDpiStrategies}
          activeId={activeDpiId} onActiveChange={setActiveDpiId}
          autoSelect={dpiAutoSelect} onAutoSelectChange={setDpiAutoSelect}
          enabled={dpiEnabled} onEnabledChange={changeDpiEnabled}
        />
      </div>
      <div className="page tg" hidden={tab !== "tg"}>
        <TgProxyPage pending={tgPending} onPortChange={setTgPort}
          enabled={tgEnabled} onEnabledChange={changeTgEnabled}
        />
      </div>
      <div className="page info" hidden={tab !== "info"}>
        <InfoPage active={tab === "info"} />
      </div>
    </div>
    {blocked && !vpnConnected && !isConnecting && <div className="app-toast" role="alert">
      Kill Switch · {prefs.language === "en" ? "Internet blocked" : "Интернет заблокирован"}
      <button className="ml-3 underline" onClick={() => invoke("disconnect_vpn").then(() => setBlocked(false))}>
        {prefs.language === "en" ? "Unblock" : "Разблокировать"}
      </button>
    </div>}
    {toast && <div className="app-toast" role="status" onClick={() => setToast(null)}>{toast.message}</div>}
    {settings && <SettingsModal flushSettings={flushSettings} settings={prefs} onChange={updateSettings} onAppearanceChange={updateSettings} onClose={() => setSettings(false)} onModeChange={changeVpnMode} />}
  </main>;
}
