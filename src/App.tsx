import { useTray } from "./Tray";
import { useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Moon, Settings, Sun } from "lucide-react";
import LiquidNavBar, { tabs, type Tab } from "./components/LiquidNavBar";
import AltFyWordmark from "./components/AltFyWordmark";
import FirstRun, { needsSetup, saveSetup } from "./components/FirstRun";
import HomePage from "./pages/HomePage";
import DpiPage, { type DpiStrategy } from "./pages/DpiPage";
import TgProxyPage, { loadTgConfig } from "./pages/TgProxyPage";
import InfoPage from "./pages/InfoPage";
import VpnPage, { type VpnServer } from "./pages/VpnPage";
import UpdatePrompt from "./components/UpdatePrompt";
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

function remembered(service: string) {
  try { return localStorage.getItem("altfy-" + service + "-enabled") === "true"; }
  catch { return false; }
}

function remember(service: string, enabled: boolean) {
  try { localStorage.setItem("altfy-" + service + "-enabled", String(enabled)); }
  catch { /* Storage may be unavailable. */ }
}

type DpiStatus = { running: boolean; zapret_running: boolean; byedpi_running: boolean; restore: boolean | null };

export default function App() {
  useEffect(() => {
    const preventContextMenu = (event: MouseEvent) => event.preventDefault();
    window.addEventListener("contextmenu", preventContextMenu, true);
    return () => window.removeEventListener("contextmenu", preventContextMenu, true);
  }, []);

  const { t } = useLanguage();
  const [setup, setSetup] = useState(needsSetup);
  useEffect(() => { if (setup) saveSetup("pending"); }, [setup]);
  const [tab, selectTab] = useState<Tab>("home");
  const [backward, setBackward] = useState(false);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const tabIndex = tabs.findIndex(item => item.id === tab);
  const setTab = (next: Tab) => {
    if (next === tab) return;
    setBackward(tabs.findIndex(item => item.id === next) < tabIndex);
    selectTab(next);
  };
  const [vpnOpened, setVpnOpened] = useState(false);
  useEffect(() => { if (tab === "vpn") setVpnOpened(true); }, [tab]);
  const { settings: prefs, saveSettings, ready, windowsStartup, flushSettings } = useAppSettings();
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
  const rerunSetup = () => { saveSetup("pending"); setSettings(false); setSetup(true); };
  const [blocked, setBlocked] = useState(false);
  const [vpnServer, setVpnServer] = useState<VpnServer | null>(() => { try { const saved = localStorage.getItem("altfy-selected-vpn"); return saved ? JSON.parse(saved) : null; } catch { return null; } });
  const [vpnConnected, setVpnConnected] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const wanted = useRef(false);
  const vpnConnecting = useRef(false);
  const vpnPollPausedUntil = useRef(0);
  const dpiPollPausedUntil = useRef(0);
  const [tgPort, setTgPort] = useState(1443);
  const [changingMode, setChangingMode] = useState(false);
  const [dpiStrategies, setDpiStrategies] = useState<DpiStrategy[]>(() => { try { const saved = localStorage.getItem("altfy-dpi-strategies"); return saved ? JSON.parse(saved) : []; } catch { return []; } });
  const [activeDpiId, setActiveDpiId] = useState(() => { try { return localStorage.getItem("altfy-active-dpi") || "zapret"; } catch { return "zapret"; } });
  const [dpiAutoSelect, setDpiAutoSelect] = useState(() => { try { return localStorage.getItem("altfy-dpi-auto") === "true"; } catch { return false; } });
  useEffect(() => { try { localStorage.setItem("altfy-dpi-auto", String(dpiAutoSelect)); } catch { /* Storage may be unavailable. */ } }, [dpiAutoSelect]);
  const [dpiEnabled, setDpiEnabled] = useState(false);
  const [zapret, setZapret] = useState(false);
  const [byedpi, setByedpi] = useState(false);
  const syncDpi = (state: DpiStatus) => {
    setDpiEnabled(state.running);
    setZapret(state.zapret_running);
    setByedpi(state.byedpi_running);
  };
  const changeDpiEnabled = (enabled: boolean) => { dpiPollPausedUntil.current = Date.now() + 2000; setDpiEnabled(enabled); window.dispatchEvent(new Event("altfy-dpi-toggle")); };
  useEffect(() => {
    let mounted = true;
    const refresh = async () => { if (Date.now() < dpiPollPausedUntil.current) return; try { const state = await invoke<DpiStatus>("get_dpi_state"); if (mounted && Date.now() >= dpiPollPausedUntil.current) syncDpi(state); } catch { /* Backend unavailable in browser preview. */ } };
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
    const subscription = isTauri() ? listen<string>("altfy-toast", event =>
      setToast({ id: Date.now() + Math.random(), message: event.payload })) : null;
    return () => {
      window.removeEventListener("altfy-toast", show);
      void subscription?.then(stop => stop()).catch(() => {});
    };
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
      if (running === enabled) remember("tg", enabled);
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
    vpnPollPausedUntil.current = Infinity;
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
    } finally {
      vpnPollPausedUntil.current = Date.now() + 500;
      setChangingMode(false);
    }
  };
  const toggleVpn = async () => {
    const previous = vpnConnected;
    if (vpnConnecting.current || changingMode) return;
    vpnPollPausedUntil.current = Date.now() + 2000;
    if (!previous && !vpnServer) { setTab("vpn"); window.dispatchEvent(new CustomEvent("altfy-toast", { detail: "Сначала выберите VPN-сервер" })); return; }
    if (previous) {
      wanted.current = false;
      setVpnConnected(false);
      try { await invoke("disconnect_vpn"); remember("vpn", false); }
      catch (error) { setVpnConnected(true); window.dispatchEvent(new CustomEvent("altfy-toast", { detail: String(error) })); }
      return;
    }
    vpnConnecting.current = true;
    setIsConnecting(true);
    const startedAt = Date.now();
    try {
      await flushSettings();
      if (prefs.mode === "tun" && !await invoke<boolean>("is_elevated")) {
        if (window.confirm(t("Для TUN нужны права администратора. Перезапустить AltFy? Для работы без повышения прав выберите системный прокси.",
          "TUN requires administrator access. Restart AltFy? System proxy works without elevation."))) {
          await invoke("restart_elevated");
        }
        return;
      }
      await invoke("connect_vpn", { id: vpnServer!.id });
      wanted.current = true;
      remember("vpn", true);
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
  useEffect(() => { try { localStorage.setItem("altfy-active-dpi", activeDpiId); } catch { /* Storage may be unavailable. */ } }, [activeDpiId]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setSettings(false); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useTray({
    name: vpnServer?.name, id: vpnServer?.id, ping: vpnServer?.ping,
    vpn: vpnConnected, busy: isConnecting || changingMode, dpi: dpiEnabled,
    tg: tgEnabled, tgPending, dark,
  }, prefs, async action => {
    if (action === "vpn" && vpnConnected) await toggleVpn();
    if (action === "tg" && !await changeTgEnabled(!tgEnabled)) throw Error();
    if (action === "dpi") {
      await invoke("set_dpi_enabled", { enabled: !dpiEnabled });
      changeDpiEnabled(!dpiEnabled);
    }
    if (action === "ping" && vpnServer) {
      const servers = await invoke<VpnServer[]>("ping_vpn_servers", { id: vpnServer.id });
      const ping = servers.find(server => server.id === vpnServer.id)?.ping ?? -1;
      setVpnServer(current => current?.id === vpnServer.id ? { ...current, ping } : current);
    }
  });

  const startupHandled = useRef(false);
  useEffect(() => {
    if (!ready || startupHandled.current) return;
    startupHandled.current = true;
    if (!isTauri() || vpnConnecting.current) return;
    if (remembered("tg")) void changeTgEnabled(true);
    void (async () => {
      const state = await invoke<DpiStatus>("get_dpi_state");
      if (state.running || !(state.restore ?? remembered("dpi"))) return;
      let options: { game?: string; ipset?: string } = {};
      try { options = JSON.parse(localStorage.getItem("altfy-dpi-options") || "{}") ?? {}; }
      catch { /* Use engine defaults. */ }
      await invoke("set_dpi_enabled", { enabled: true, gameFilter: options.game, ipsetFilter: options.ipset });
      syncDpi(await invoke<DpiStatus>("get_dpi_state"));
    })().catch(error => setToast({ id: Date.now(), message: String(error) }));

    const autoConnect = (windowsStartup && prefs.autostart && prefs.connectWithWindows)
      || (prefs.autoConnect && remembered("vpn"));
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
      wanted.current = true;
      remember("vpn", true);
      setVpnConnected(true);
    })().catch(error => setToast({ id: Date.now(), message: String(error) })).finally(() => {
      if (autoConnect) {
        vpnConnecting.current = false;
        setIsConnecting(false);
      }
    });
  }, [ready]);

  const [retrying, setRetrying] = useState(false);
  const recover = async () => {
    if (vpnConnecting.current || changingMode) throw Error(t("Подождите", "Please wait"));
    wanted.current = false;
    setRetrying(false);
    remember("vpn", false);
    remember("dpi", false);
    vpnConnecting.current = true;
    try {
      await invoke("restore_network");
    } finally {
      vpnConnecting.current = false;
      setVpnConnected(await invoke<boolean>("get_vpn_status"));
      setBlocked(await invoke<boolean>("kill_switch_active"));
    }
  };

  useEffect(() => {
    setRetrying(false);
    if (!ready || !prefs.autoReconnect || !vpnServer?.id || !isTauri()) return;
    if (wanted.current && !vpnConnected) setRetrying(true);
    let active = true;
    let checking = false;
    let last = Date.now();
    let next = 0;
    let delay = 3000;
    let failures = 0;
    const available = () => active && wanted.current && !vpnConnecting.current
      && (navigator.onLine || blocked) && Date.now() >= vpnPollPausedUntil.current;
    const check = async (changed = false) => {
      const now = Date.now();
      const woke = now - last > 30000;
      last = now;
      if (checking || !available() || (!changed && !woke && now < next)) return;
      checking = true;
      try {
        const running = await invoke<boolean>("get_vpn_status");
        if (!available()) return;
        if (running) {
          const reachable = await invoke("external_address", { proxy: true });
          if (!available()) return;
          if (reachable) {
            failures = 0;
            delay = 3000;
            next = Date.now() + 60000;
            return;
          }
          if (++failures < 2) {
            next = Date.now() + 5000;
            return;
          }
        }
        await flushSettings();
        if (!available()) return;
        vpnConnecting.current = true;
        setIsConnecting(true);
        try {
          await invoke("connect_vpn", { id: vpnServer.id });
          setVpnConnected(true);
          next = Date.now() + delay;
          delay = Math.min(delay * 2, 120000);
        } finally {
          vpnConnecting.current = false;
          setIsConnecting(false);
        }
      } catch {
        next = Date.now() + delay;
        delay = Math.min(delay * 2, 120000);
      } finally { checking = false; }
    };
    const changed = () => void check(true);
    const network = (navigator as Navigator & { connection?: EventTarget }).connection;
    network?.addEventListener("change", changed);
    window.addEventListener("online", changed);
    const timer = window.setInterval(() => void check(), 3000);
    return () => {
      active = false;
      clearInterval(timer);
      network?.removeEventListener("change", changed);
      window.removeEventListener("online", changed);
    };
  }, [ready, prefs.autoReconnect, vpnServer?.id, vpnConnected, blocked]);

  if (!ready) return null;

  return <main id="app-root" className="app-shell">
    <div className="starfield" aria-hidden="true">{dark ? stars : <NetworkBackground />}</div>
    {setup ? <FirstRun
      onFinish={() => { saveSetup("done"); setSetup(false); setTab("home"); }}
      onScan={(items, id) => {
        setDpiStrategies(items);
        setActiveDpiId(id);
        setZapret(true);
        setDpiEnabled(true);
      }}
      tgEnabled={tgEnabled} tgPending={tgPending} onTg={changeTgEnabled} onPort={setTgPort}
    /> : <>
    <header className="header h-12">
      <AltFyWordmark />
      <LiquidNavBar tab={tab} onChange={setTab} />
      <div className="header-actions">
        <button className="header-button" onClick={() => setSettings(true)} aria-label={t("Настройки")} title={t("Настройки")}><Settings size={18} /></button>
        <button className="header-button" onClick={() => updateSettings({ ...prefs, theme: nextTheme })} title={themeLabel} aria-label={themeLabel}><ThemeIcon size={18} /></button>
      </div>
    </header>
    <svg width="0" height="0" aria-hidden="true" className="absolute">
      <filter id="slide-trail" colorInterpolationFilters="sRGB">
        <feGaussianBlur stdDeviation={`${prefs.motionBlur * .12} 0`} />
      </filter>
      <filter id="slide-tail" colorInterpolationFilters="sRGB">
        <feGaussianBlur stdDeviation={`${prefs.motionBlur * .045} 0`} />
      </filter>
    </svg>
    <div className="content" data-backward={backward} data-motion={prefs.motionBlur > 0}
      onTouchStart={event => {
        const touch = event.touches[0];
        swipe.current = event.touches.length === 1 && event.currentTarget.contains(event.target as Node)
          && !(event.target as Element).closest("input,textarea,select,button,.carousel-viewport,.power-stage,[role=dialog]")
          ? { x: touch.clientX, y: touch.clientY } : null;
      }}
      onTouchCancel={() => { swipe.current = null; }}
      onTouchEnd={event => {
        const start = swipe.current;
        swipe.current = null;
        if (!start) return;
        const touch = event.changedTouches[0];
        const dx = touch.clientX - start.x;
        if (Math.abs(dx) < Math.max(56, Math.abs(touch.clientY - start.y) * 2)) return;
        const next = tabs[tabIndex + (dx < 0 ? 1 : -1)];
        if (next) setTab(next.id);
      }}>
      <div className="page home" hidden={tab !== "home"}>
        <HomePage active={tab === "home"}
          motionBlur={prefs.motionBlur}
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
          enabled={zapret} onEnabledChange={setZapret} byedpi={byedpi} setByedpi={setByedpi}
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
    </>}
    {retrying && !blocked && !vpnConnected && !isConnecting && <div className="app-toast" role="status">
      {t("Переподключение VPN", "Reconnecting VPN")}
      <button className="ml-3 underline" onClick={() => {
        wanted.current = false;
        remember("vpn", false);
        setRetrying(false);
      }}>{t("Отмена", "Cancel")}</button>
    </div>}
    {blocked && !vpnConnected && !isConnecting && <div className="app-toast" role="alert">
      Kill Switch · {prefs.language === "en" ? "Internet blocked" : "Интернет заблокирован"}
      <button className="ml-3 underline" onClick={() => {
        wanted.current = false;
        remember("vpn", false);
        void invoke("disconnect_vpn").then(() => setBlocked(false));
      }}>
        {prefs.language === "en" ? "Unblock" : "Разблокировать"}
      </button>
    </div>}
    {toast && <div className="app-toast" role="status" onClick={() => setToast(null)}>{toast.message}</div>}
    {!setup && <UpdatePrompt enabled={prefs.autoUpdates} />}
    {settings && <SettingsModal recover={recover} restore={async next => {
      if (vpnConnected || isConnecting || changingMode || blocked) throw Error(t("Сначала отключите VPN", "Disconnect VPN first"));
      await saveSettings(next);
    }} flushSettings={flushSettings} settings={prefs} onChange={updateSettings} onAppearanceChange={updateSettings} onClose={() => setSettings(false)} onModeChange={changeVpnMode} onRerunSetup={rerunSetup} />}
  </main>;
}
