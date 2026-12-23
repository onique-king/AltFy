import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Copy, Eye, EyeOff, ExternalLink, RefreshCw, Send } from "lucide-react";
import "./DpiPage.css";
import "./TgProxyPage.css";
import { useLanguage } from "../i18n/translations";

type Config = { port: number; autoDc: boolean; poolSize: number; secret: string; useCfCdn: boolean; disableH2: boolean };
const defaults: Config = { port: 1443, autoDc: true, poolSize: 4, secret: "", useCfCdn: false, disableH2: false };
export const readTgConfig = (): Config => { try { return { ...defaults, ...JSON.parse(localStorage.getItem("altfy-tg-config") || "{}") }; } catch { return defaults; } };
function savePublicConfig(config: Config) {
  const { secret: _, ...options } = config;
  localStorage.setItem("altfy-tg-config", JSON.stringify(options));
}

export async function loadTgConfig(): Promise<Config> {
  const secret = await invoke<string>("telegram_secret", { legacy: readTgConfig().secret, rotate: false });
  const current = readTgConfig();
  if (current.secret) savePublicConfig(current);
  return { ...current, secret };
}

type Props = { setup?: boolean; onPortChange: (port: number) => void; enabled: boolean; pending: boolean; onEnabledChange: (enabled: boolean) => Promise<boolean> };

export default function TgProxyPage({ setup, onPortChange, enabled, onEnabledChange, pending }: Props) {
  const [config, setConfig] = useState<Config>(readTgConfig);
  useEffect(() => onPortChange(config.port), [config.port, onPortChange]);
  const [visible, setVisible] = useState(false);
  const locked = pending || enabled;
  const [download, setDownload] = useState("");
  const { t } = useLanguage();
  const notify = (message: string) => window.dispatchEvent(new CustomEvent("altfy-toast", { detail: message }));
  const update = (patch: Partial<Config>) => {
    const next = { ...config, ...patch };
    try {
      savePublicConfig(next);
      setConfig(next);
    } catch { notify(t("Не удалось сохранить настройки", "Could not save settings")); }
  };
  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    loadTgConfig().then(next => { if (!disposed) setConfig(next); }).catch(error => notify(String(error)));
    return () => { disposed = true; };
  }, []);
  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    listen<{ name: string; message: string; done: boolean }>("download-progress", ({ payload }) => {
      if (payload.name !== "tg-ws-proxy.exe") return;
      if (payload.done) { setDownload(""); notify(payload.message); }
      else setDownload(payload.message);
    }).then(stop => { if (disposed) stop(); else unlisten = stop; }).catch(error => notify(String(error)));
    return () => { disposed = true; unlisten?.(); };
  }, []);
  const link = `tg://proxy?server=127.0.0.1&port=${config.port}&secret=dd${config.secret}`;
  const validPort = Number.isInteger(config.port) && config.port > 0 && config.port <= 65535;
  const valid = validPort && /^[a-f0-9]{32}$/i.test(config.secret);
  const connectTelegram = async () => {
    if (!enabled && !await onEnabledChange(true)) return;
    try { await invoke("open_external_url", { url: link }); }
    catch { notify(t("Не удалось открыть Telegram. Нажмите «Ссылка» и вставьте её в «Избранное» Telegram Desktop.", "Click Link and paste it into Saved Messages in Telegram Desktop.")); }
  };
  const copy = async (value: string) => { try { await navigator.clipboard.writeText(value); notify(t("Скопировано", "Copied")); } catch (error) { notify(String(error)); } };
  const toggle = (label: string, value: boolean, change: (value: boolean) => void, disabled = locked) => <label className="tg-row"><span>{label}</span><input type="checkbox" checked={value} disabled={disabled} onChange={event => change(event.target.checked)} /></label>;
  const portField = <label className="tg-port-label">{t("Локальный порт", "Local port")}<span className="tg-port-input"><span className="whitespace-nowrap shrink-0">127.0.0.1 :</span><input type="number" min="1" max="65535" value={config.port || ""} disabled={locked} onChange={event => update({ port: Number(event.target.value) })} /></span></label>;
  const downloadNotice = download && createPortal(<div role="status" className="app-toast">{download}</div>, document.body);
  if (setup) return <>
    <div className="setup-box">
      {portField}
      {!validPort && <small role="alert">{t("Укажите порт от 1 до 65535", "Enter a port from 1 to 65535")}</small>}
      {toggle(t("Локальный прокси", "Local proxy"), enabled, value => void onEnabledChange(value), pending || (!enabled && !valid))}
    </div>
    <button className="setup-primary" disabled={!valid || pending} onClick={() => void connectTelegram()}>
      <ExternalLink size={16}/>{pending ? t("Запускаем…", "Starting…") : t("Добавить в Telegram", "Add to Telegram")}
    </button>
    {downloadNotice}
  </>;
  return <section className="tg-page">
    <div className={`card tg-status-card ${enabled ? "enabled" : ""}`}>
      <div className="tg-status-top"><span className="tg-large-icon"><Send size={25} /></span><span className="tg-ping">{pending ? t("Подождите…","Working…") : enabled ? t("Запущен","Running") : t("Выключен","Off")}</span></div>
      <div className="tg-status-copy"><h1>TG-WS Proxy</h1><p>127.0.0.1:{config.port}</p></div>
      <button className={`switch tg-power ${enabled ? "on" : ""}`} role="switch" aria-checked={enabled} disabled={pending || (!enabled && !valid)} aria-label="TG-WS Proxy" onClick={() => onEnabledChange(!enabled)}><span /></button>
      <div className="tg-actions">
        <button disabled={!valid || pending} onClick={() => void connectTelegram()}><ExternalLink size={15}/>{t("Добавить в Telegram","Add to Telegram")}</button>
        <button disabled={!valid || pending} onClick={() => void copy(link)}><Copy size={15}/>{t("Ссылка","Link")}</button>
      </div>
    </div>
    {downloadNotice}
    <div className="card tg-settings"><h2>{t("Подключение", "Connection")}</h2>
      {portField}
      {toggle(t("Адреса DC без перенаправлений", "Use DC addresses without overrides"), config.autoDc, autoDc => update({ autoDc }))}
      <div className="tg-pool"><span>{t("Число соединений WebSocket", "WebSocket connection pool")}</span><div>{[2, 4, 6].map(size => <button key={size} disabled={locked} className={config.poolSize === size ? "selected" : ""} onClick={() => update({ poolSize: size })}>{size}</button>)}</div></div>
    </div>
    <div className="card tg-settings"><h2>{t("Безопасность", "Security")}</h2><label className="tg-port-label">{t("Секрет для Telegram", "Secret key")}<span className="tg-port-input"><input type={visible ? "text" : "password"} value={config.secret ? `dd${config.secret}` : ""} readOnly /><button aria-label={visible ? t("Скрыть", "Hide") : t("Показать", "Show")} onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={16} /> : <Eye size={16} />}</button></span></label>
      <div className="tg-actions"><button onClick={() => void copy(`dd${config.secret}`)} disabled={!config.secret}><Copy size={15} />{t("Копировать", "Copy")}</button><button disabled={locked} onClick={() => invoke<string>("telegram_secret", { legacy: null, rotate: true }).then(secret => update({ secret })).catch(error => notify(String(error)))}><RefreshCw size={15} />{t("Пересоздать", "Regenerate")}</button></div>
    </div>
    <div className="card tg-settings">
      <h2>{t("Как подключить", "How to connect")}</h2>
      <p className="my-2 text-xs leading-relaxed text-[var(--muted)]">{t("Нажмите «Добавить в Telegram» и подтвердите прокси в Telegram Desktop на этом ПК. AltFy запустит ядро автоматически. Оставьте AltFy открытым или сверните в трей.", "Click Add to Telegram and confirm the proxy in Telegram Desktop on this PC. AltFy starts the core automatically. Keep AltFy running or in the tray.")}</p>
      {toggle(t("Резерв через Cloudflare", "Cloudflare fallback"), config.useCfCdn, useCfCdn => update({ useCfCdn }))}
      {toggle(t("HTTP/2 для медиа", "HTTP/2 for media"), !config.disableH2, enabled => update({ disableH2: !enabled }), locked || !config.useCfCdn)}
    </div>
  </section>;
}
