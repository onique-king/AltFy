import { useLayoutEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import type { Language } from "./i18n/translations";

export const accents = {
  red: "Антарес (Красный)",
  indigo: "Сириус (Синий)",
  emerald: "Туманность Ориона (Зелёный)",
  mono: "Белый карлик (Белый)",
  graphite: "Графит (Чёрный)",
} as const;

export const fonts = {
  system: "Системный",
  brand: "Фирменный",
  classic: "Классический",
  custom: "Свой шрифт",
} as const;

export const themes = { dark: "Тёмная", light: "Светлая", system: "Системная" } as const;

type Routing = "system" | "direct_apps" | "vpn_apps";
export type AppSettings = {
  language: Language;
  theme: keyof typeof themes;
  accent: keyof typeof accents | "custom";
  customColor: string;
  font: keyof typeof fonts;
  customFont: string;
  radius: number;
  motionBlur: number;
  autostart: boolean;
  connectWithWindows: boolean;
  autoConnect: boolean;
  autoReconnect: boolean;
  autoUpdates: boolean;
  pingType: "tcp" | "icmp" | "get" | "head";
  pingTimeout: number;
  autoSpeedTest: boolean;
  minimizeToTray: boolean;
  mode: "tun" | "proxy";
  socksPort: number;
  httpPort: number;
  lan: boolean;
  killSwitch: boolean;
  strictTun: boolean;
  fragmentation: boolean;
  packetInterval: string;
  mux: boolean;
  ipType: "auto" | "ipv4" | "ipv6" | "ipv4_only";
  routing: Routing;
  split_tunneling: boolean;
  apps: string[];
  domains: string[];
  userAgent: string;
  secondaryUserAgent: string;
  hideHwid: boolean
};

export const defaults: AppSettings = {
  language: "ru",
  theme: "dark",
  accent: "red",
  customColor: "#7C62FF",
  font: "brand",
  customFont: "",
  radius: 15,
  motionBlur: 20,
  autostart: false,
  connectWithWindows: false,
  autoConnect: false,
  autoReconnect: false,
  autoUpdates: false,
  pingType: "tcp",
  pingTimeout: 3,
  autoSpeedTest: true,
  minimizeToTray: true,
  mode: "tun",
  socksPort: 2080,
  httpPort: 2081,
  lan: false,
  killSwitch: false,
  strictTun: false,
  fragmentation: false,
  packetInterval: "",
  mux: false,
  ipType: "auto",
  routing: "system",
  split_tunneling: false,
  apps: [],
  domains: [],
  userAgent: "chrome_windows",
  secondaryUserAgent: "happ-android",
  hideHwid: false,
};

const storageKey = "altfy-settings";

function loadSettings(disk: Partial<AppSettings> = {}): AppSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(storageKey) || "{}") ?? {};
    const local = Object.fromEntries(Object.keys(defaults).flatMap(key => {
      const alias = key === "split_tunneling" ? "splitTunneling" : key.replace(/[A-Z]/g, c => "_" + c.toLowerCase());
      const value = raw[key] ?? raw[alias];
      return value == null ? [] : [[key, value]];
    }));
    const saved = { ...defaults, ...disk, ...local };
    const theme = local.theme ?? localStorage.getItem("altfy-theme") ?? disk.theme;
    return {
      ...saved,
      theme: Object.keys(themes).includes(theme) ? theme : defaults.theme,
      accent: saved.accent === "custom" || Object.keys(accents).includes(saved.accent) ? saved.accent : defaults.accent,
      customColor: /^#[0-9a-f]{6}$/i.test(saved.customColor) ? saved.customColor : defaults.customColor,
      font: Object.keys(fonts).includes(saved.font) ? saved.font : defaults.font,
      customFont: typeof saved.customFont === "string" ? saved.customFont : "",
      radius: Number.isInteger(saved.radius) && saved.radius >= 1 && saved.radius <= 30 ? saved.radius : defaults.radius,
      motionBlur: Number.isInteger(saved.motionBlur) && saved.motionBlur >= 0 && saved.motionBlur <= 100 ? saved.motionBlur : defaults.motionBlur,
      mode: saved.mode === "proxy" ? "proxy" : defaults.mode,
      minimizeToTray: saved.minimizeToTray ?? defaults.minimizeToTray,
      routing: ["system", "direct_apps", "vpn_apps"].includes(saved.routing) ? saved.routing : defaults.routing,
      userAgent: ["chrome_windows", "safari_macos", "safari_ios", "firefox_windows", "chrome_android"].includes(saved.userAgent) ? saved.userAgent : defaults.userAgent,
      apps: Array.isArray(saved.apps) ? saved.apps : defaults.apps,
      domains: Array.isArray(saved.domains) ? saved.domains : [],
      hideHwid: saved.hideHwid ?? false,
      pingType: ["icmp", "get", "head"].includes(saved.pingType) ? saved.pingType : "tcp",
      pingTimeout: [1, 3, 5, 10].includes(saved.pingTimeout) ? saved.pingTimeout : 3,
      secondaryUserAgent: ["none", "happ-android", "happ-windows", "hiddify", "clashmeta", "v2rayng"].includes(saved.secondaryUserAgent)
        ? saved.secondaryUserAgent : defaults.secondaryUserAgent,
      socksPort: validPort(saved.socksPort) ? saved.socksPort : defaults.socksPort,
      httpPort: validPort(saved.httpPort) ? saved.httpPort : defaults.httpPort,
      language: saved.language === "en" || saved.language === "zh" ? saved.language : "ru",
    };
  } catch { return { ...defaults, ...disk }; }
}

function validPort(value: number) {
  return Number.isInteger(value) && value > 0 && value <= 65535;
}

export function useAppSettings() {
  const [settings, setSettings] = useState(() => loadSettings());
  const [ready, setReady] = useState(!isTauri());
  const [windowsStartup, setWindowsStartup] = useState(false);
  const pending = useRef(Promise.resolve());
  const persisted = useRef(settings);
  const { theme, accent, radius, motionBlur, customColor, font, customFont } = settings;

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.font = font;
    root.style.setProperty("--custom-font", JSON.stringify(customFont.trim()));
    root.dataset.accent = accent;
    root.removeAttribute("data-dark-accent");
    if (accent === "custom") {
      const rgb = [1, 3, 5].map(i => parseInt(customColor.slice(i, i + 2), 16) / 255);
      const [r, g, b] = rgb.map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
      const light = .2126 * r + .7152 * g + .0722 * b > .18;
      if (Math.max(r, g, b) < .045) root.setAttribute("data-dark-accent", "");
      root.style.setProperty("--accent", customColor);
      root.style.setProperty("--on-accent", light ? "#08080A" : "#fff");
    } else {
      root.style.removeProperty("--accent");
      root.style.removeProperty("--on-accent");
    }
  }, [accent, customColor, font, customFont]);

  useLayoutEffect(() => {
    const root = document.documentElement;
    const system = window.matchMedia("(prefers-color-scheme: dark)");
    const applyTheme = () => root.classList.toggle("dark", theme === "dark" || (theme === "system" && system.matches));
    applyTheme();
    root.style.setProperty("--radius", `${radius}px`);
    root.style.setProperty("--motion-blur-px", `${motionBlur * .04}px`);
    if (theme === "system") system.addEventListener("change", applyTheme);
    return () => system.removeEventListener("change", applyTheme);
  }, [theme, radius]);

  const saveLocal = (next: AppSettings) => {
    setSettings(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
      localStorage.setItem("altfy-theme", next.theme);
    } catch { /* Storage may be unavailable. */ }
    if (next.language !== settings.language) window.dispatchEvent(new Event("altfy-language"));
  };
  const saveSettings = async (next: AppSettings) => {
    saveLocal(next);
    if (!isTauri()) return;
    const write = pending.current.catch(() => {}).then(async () => {
      await invoke("save_settings", { settings: next });
      persisted.current = next;
    });
    pending.current = write;
    try { await write; }
    catch (error) {
      if (pending.current === write) saveLocal(persisted.current);
      throw error;
    }
  };

  useLayoutEffect(() => {
    if (!isTauri()) return;
    let active = true;
    void Promise.all([
      invoke<AppSettings>("get_app_settings"),
      invoke<boolean>("windows_startup").catch(() => false),
    ]).then(([disk, atLogin]) => {
      if (!active) return;
      setWindowsStartup(atLogin);
      persisted.current = disk;
      // Queue the write before rendering so flushSettings still waits for it.
      void saveSettings(loadSettings(disk)).catch(error => {
        if (active) window.dispatchEvent(new CustomEvent("altfy-toast", { detail: String(error) }));
      });
    }).catch(error => {
      if (active) window.dispatchEvent(new CustomEvent("altfy-toast", { detail: String(error) }));
    }).finally(() => { if (active) setReady(true); });
    return () => { active = false; };
  }, []);

  return { settings, saveSettings, ready, windowsStartup, flushSettings: () => pending.current };
}
