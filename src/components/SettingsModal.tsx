import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { invoke } from "@tauri-apps/api/core";
import { ChevronDown, Copy, ChevronRight, Eye, EyeOff, Plus, Trash2, X, Search, RotateCcw } from "lucide-react";
import CustomSelect from "./CustomSelect";
import { useLanguage, type Language } from "../i18n/translations";

import { accents, defaults, fonts, themes, type AppSettings as Settings } from "../settings";
import LinkConverterModal from "./LinkConverterModal";
import { AdminSession, Backup, NetworkTools } from "./Maintenance";
import ColorWheel from "./ColorWheel";

function Toggle({ label, description, checked, disabled, onChange }: { label: string; description?: string; checked: boolean; disabled?: boolean; onChange: (value: boolean) => void }) { return <div className="settings-row"><div className="settings-copy"><span>{label}</span>{description && <small>{description}</small>}</div><button type="button" className={`switch${checked ? " on" : ""}`} role="switch" disabled={disabled} style={disabled ? { opacity: 0.5, cursor: "not-allowed" } : undefined} aria-label={label} aria-checked={checked} onClick={() => onChange(!checked)}><span /></button></div>; }
type Props = {
  flushSettings: () => Promise<void>;
  settings: Settings;
  onChange: (settings: Settings) => void;
  onAppearanceChange: (settings: Settings) => void;
  onClose: () => void;
  onModeChange: (mode: Settings["mode"], next?: Settings) => void;
  recover: () => Promise<void>;
  restore: (next: Settings) => Promise<void>;
  onRerunSetup: () => void;
};

function AppearanceSlider({ value, onSave, label, id, min, max, unit }: { label: string; id: string; min: number; max: number; unit: string; value: number; onSave: (level: number) => void }) {
  const preview = (n: number) => { if (unit === "px") document.documentElement.style.setProperty("--radius", n + unit); };
  const [level, setLevel] = useState(value);
  const pending = useRef<number | null>(null);

  useEffect(() => {
    setLevel(value);
    return () => {
      if (pending.current !== null) preview(value);
      pending.current = null;
    };
  }, [value]);

  const commit = () => {
    const next = pending.current;
    pending.current = null;
    if (next !== null && next !== value) onSave(next);
  };
  const cancel = () => {
    if (pending.current === null) return;
    pending.current = null;
    setLevel(value);
    preview(value);
  };

  return (
    <div className="settings-block">
      <div className="flex items-center justify-between">
        <label htmlFor={id}>{label}</label>
        <output htmlFor={id} className="rounded-md border border-[var(--border)] bg-[var(--subtle)] px-2 py-0.5 font-mono text-xs tabular-nums">
          {level}{unit}
        </output>
      </div>
      <input id={id} className="radius-slider" type="range" min={min} max={max} step={1}
        value={level} aria-valuetext={`${level}${unit}`}
        style={{ backgroundSize: `${(level - min) / (max - min) * 100}% 4px, 100% 4px` }}
        onChange={event => {
          const next = event.currentTarget.valueAsNumber;
          pending.current = next;
          setLevel(next);
          preview(next);
        }}
        onPointerUp={commit} onKeyUp={commit} onPointerCancel={cancel} onBlur={commit} />
    </div>
  );
}

export default function SettingsModal({ recover, restore, flushSettings, settings, onChange, onAppearanceChange, onClose, onModeChange, onRerunSetup }: Props) {
  const [signed, setSigned] = useState(false);
  useEffect(() => {
    void invoke<boolean>("updates_configured").then(setSigned).catch(() => {});
  }, []);
  const [fragmentationOpen, setFragmentationOpen] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [converter, setConverter] = useState(false);
  const [hwid, setHwid] = useState("—");
  const [showHwid, setShowHwid] = useState(false);
  const [processPickerOpen, setProcessPickerOpen] = useState(false);
  const [processSearch, setProcessSearch] = useState("");
  const [processes, setProcesses] = useState<string[]>([]);
  const [appPath, setAppPath] = useState("");
  const scrollFilter = useRef<SVGFEGaussianBlurElement>(null);
  const scroll = useRef({ top: 0, time: 0, frame: 0, strength: 0, timer: 0 });
  useEffect(() => () => {
    cancelAnimationFrame(scroll.current.frame);
    clearTimeout(scroll.current.timer);
  }, []);
  const { t } = useLanguage();
  useEffect(() => { void invoke<string>("get_device_hwid").then(setHwid).catch(() => {}); }, []);
  useEffect(() => { if (!processPickerOpen) return; void invoke<string[]>("get_running_processes").then(setProcesses).catch(error => window.dispatchEvent(new CustomEvent("altfy-toast", { detail: String(error) }))); }, [processPickerOpen]);
  const update = <K extends keyof Settings>(key: K, value: Settings[K]) => onChange({ ...settings, [key]: value });
  const addApp = (value: string) => { const path = value.trim(); if (path && !settings.apps.includes(path)) update("apps", [...settings.apps, path]); };
  const [domainInput, setDomainInput] = useState("");
  const addDomains = () => {
    try {
      const additions = domainInput.split(/[\s,;]+/).filter(Boolean).map(raw => {
        const domain = raw.replace(/^(?:\*\.|\.)/, "");
        const url = new URL(domain.includes("://") ? domain : "https://" + domain);
        if (!url.hostname || url.username || url.password) throw new Error();
        return url.hostname.replace(/\.$/, "");
      });
      update("domains", [...new Set([...settings.domains, ...additions])]);
      setDomainInput("");
    } catch { window.dispatchEvent(new CustomEvent("altfy-toast", { detail: t("Проверьте доменное имя", "Check the domain name") })); }
  };
  const reset = () => { onModeChange(defaults.mode, defaults); setConfirmReset(false); };
  const options = (items: [string, string][]) => items.map(([value, label]) => ({ value, label: t(label) }));
  return <div className="overlay fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm" onClick={onClose}>
    <div className="dialog settings-dialog" role="dialog" aria-modal="true" aria-labelledby="settings-title" onClick={event => event.stopPropagation()}>
      <div className="dialog-heading"><h2 id="settings-title">{t("Настройки")}</h2><button className="close-button" onClick={onClose} aria-label={t("Закрыть")}><X size={20} /></button></div>
      <svg width="0" height="0" aria-hidden="true" className="absolute">
        <filter id="scroll-trail" colorInterpolationFilters="sRGB">
          <feGaussianBlur ref={scrollFilter} stdDeviation="0 0" />
        </filter>
      </svg>
      <div className="settings-scroll" onScroll={event => {
        const panel = event.currentTarget;
        const state = scroll.current;
        const now = performance.now();
        const speed = Math.abs(panel.scrollTop - state.top) / Math.max(8, Math.min(32, now - state.time));
        state.top = panel.scrollTop;
        state.time = now;
        if (!settings.motionBlur || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        state.strength = Math.max(state.strength * .6, Math.min(8, speed * 2.6) * settings.motionBlur / 100);
        const stop = () => {
          cancelAnimationFrame(state.frame);
          panel.style.filter = "";
          state.frame = state.strength = 0;
        };
        clearTimeout(state.timer);
        state.timer = window.setTimeout(stop, 140);
        if (state.frame) return;
        const paint = (time: number) => {
          const amount = state.strength * Math.exp(-Math.max(0, time - state.time - 16) / 38);
          if (amount < .15) return stop();
          scrollFilter.current?.setAttribute("stdDeviation", "0 " + amount.toFixed(1));
          panel.style.filter = "url(#scroll-trail)";
          state.frame = requestAnimationFrame(paint);
        };
        state.frame = requestAnimationFrame(paint);
      }}>
        <section className="settings-group"><h3>{t("Внешний вид и общие")}</h3><div className="settings-card">
          <div className="settings-row">
            <span>{t("Тема")}</span>
            <div className="settings-segment" role="group" aria-label={t("Тема")}>
              {(["system", "light", "dark"] as const).map(value =>
                <button key={value} aria-pressed={settings.theme === value} onClick={() => update("theme", value)}>{t(themes[value])}</button>)}
            </div>
          </div>
          <div className="settings-row">
            <span>{t("Акцент")}</span>
            <div className="accent-picker" role="group" aria-label={t("Акцент")}>
              {settings.accent !== "custom" && <span>{t(accents[settings.accent])}</span>}
              {(Object.keys(accents) as (keyof typeof accents)[]).map(value =>
                <button key={value} data-accent={value} title={t(accents[value])} aria-label={t(accents[value])}
                  aria-pressed={settings.accent === value} onClick={() => update("accent", value)} />)}
              <button type="button" className="secondary-action" aria-pressed={settings.accent === "custom"}
                onClick={() => onAppearanceChange({ ...settings, accent: "custom" })}>{t("Свой цвет")}</button>
            </div>
          </div>
          {settings.accent === "custom" && <ColorWheel color={settings.customColor}
            onChange={customColor => onAppearanceChange({ ...settings, customColor })} />}
          <div className="settings-row">
            <span>{t("Шрифт интерфейса")}</span>
            <CustomSelect value={settings.font} ariaLabel={t("Шрифт интерфейса")} options={options(Object.entries({ ...fonts, brand: "Spectre" }))}
              onChange={value => onAppearanceChange({ ...settings, font: value as Settings["font"] })} />
          </div>
          {settings.font === "custom" && <label className="settings-row">
            <span>{t("Название шрифта")}</span>
            <input className="font-name" placeholder="Segoe UI" maxLength={100} value={settings.customFont}
              onChange={event => onAppearanceChange({ ...settings, customFont: event.target.value })} />
          </label>}
          <AppearanceSlider id="interface-radius" min={1} max={30} unit="px" label={t("Скругление интерфейса", "Interface corner radius")} value={settings.radius} onSave={radius => onAppearanceChange({ ...settings, radius })} />
          <AppearanceSlider id="motion-blur" min={0} max={100} unit="%" label={t("Размытие в движении", "Motion blur")} value={settings.motionBlur} onSave={motionBlur => onAppearanceChange({ ...settings, motionBlur })} />
          <label className="settings-row"><span>{t("Язык")}</span><CustomSelect value={settings.language} ariaLabel={t("Язык")} options={[{value:"ru",label:"Русский"},{value:"en",label:"English"},{value:"zh",label:"中文"}]} onChange={value => update("language", value as Language)} /></label>
          <Toggle label={t("Автозапуск с Windows")} checked={settings.autostart} onChange={value=>update("autostart",value)}/>
          <Toggle label={t("Автоподключение VPN с Windows")}
            description={t("При входе в Windows AltFy подключится к последнему серверу, даже если вы отключили VPN вручную. Для этого включите автозапуск с Windows.")}
            disabled={!settings.autostart} checked={settings.autostart && settings.connectWithWindows}
            onChange={value => update("connectWithWindows", value)} />
          <Toggle label={t("Сворачивать в трей при закрытии")} checked={settings.minimizeToTray} onChange={value=>update("minimizeToTray",value)}/>
          <Toggle label={t("Автообновления AltFy", "AltFy auto updates")}
            description={signed ? t("Проверять GitHub раз в день. Перед установкой спросить.", "Check GitHub daily. Ask before installing.")
              : t("В сборке нет ключа обновлений", "No update key in this build")}
            disabled={!signed} checked={signed && settings.autoUpdates} onChange={v => update("autoUpdates", v)} />
          <button type="button" className="settings-row settings-reconfigure" onClick={onRerunSetup}>
            <span className="settings-copy"><span>{t("Запустить первичную настройку заново", "Run initial setup again")}</span><small>{t("Повторно подобрать DPI и настроить TG-WS", "Re-scan DPI and configure TG-WS again")}</small></span>
            <RotateCcw size={16} aria-hidden="true" />
          </button>
        </div></section>
        <section className="settings-group"><h3>{t("Туннель и сеть (sing-box)")}</h3><div className="settings-card">
          <div className="settings-block"><span>{t("Режим работы")}</span><div className="settings-segment"><button className={settings.mode==="tun"?"selected":""} onClick={()=>onModeChange("tun")}>TUN<small>{t("Виртуальный адаптер")}</small></button><button className={settings.mode==="proxy"?"selected":""} onClick={()=>onModeChange("proxy")}>{t("Системный прокси")}</button></div></div>
          <div className="settings-fragment">
            {(["socksPort", "httpPort"] as const).map(field =>
              <label key={field}>{field === "socksPort" ? t("Порт SOCKS5") : t("Порт HTTP")}
                <input type="number" min="1" max="65535" required defaultValue={settings[field]} key={settings[field]}
                  onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
                  onBlur={e => {
                    const input = e.currentTarget;
                    if (!input.validity.valid || input.valueAsNumber === settings[field === "httpPort" ? "socksPort" : "httpPort"]) {
                      input.value = String(settings[field]);
                      window.dispatchEvent(new CustomEvent("altfy-toast", { detail: t("Укажите разные порты от 1 до 65535", "Choose distinct ports from 1 to 65535") }));
                    } else if (input.valueAsNumber !== settings[field]) update(field, input.valueAsNumber);
                  }} />
              </label>)}
          </div>
          <Toggle label={t("Переподключать VPN", "Reconnect VPN")}
            description={t("После обрыва, смены сети или выхода из сна. Проверка через Cloudflare.", "After a drop, network change or wake. Checks via Cloudflare.")}
            checked={settings.autoReconnect} onChange={v => update("autoReconnect", v)} />
          <Toggle label={t("Разрешить подключения из LAN")} description={t("Другие устройства в сети смогут использовать ваш прокси без пароля. Включайте только в доверенной сети.","Other devices can use your proxy without a password. Enable only on trusted networks.")} checked={settings.lan} onChange={value=>update("lan",value)}/><Toggle label={t("Фрагментация")} checked={settings.fragmentation} onChange={value=>update("fragmentation",value)}/><Toggle label={t("Мультиплексор (Mux)")} checked={settings.mux} onChange={value=>update("mux",value)}/>
          {settings.fragmentation&&<><button type="button" className="settings-row settings-expand" aria-expanded={fragmentationOpen} onClick={()=>setFragmentationOpen(!fragmentationOpen)}>{t("Расширенные настройки фрагментации")}<ChevronDown size={17} className={fragmentationOpen?"expanded":""}/></button>{fragmentationOpen&&<div className="settings-fragment"><label>{t("Резервная задержка TLS, мс")}<input type="number" min="0" value={settings.packetInterval} onChange={e=>update("packetInterval",e.target.value)}/></label></div>}</>}
          <label className="settings-row"><span>{t("Предпочитаемый тип IP")}</span><CustomSelect value={settings.ipType} ariaLabel={t("Предпочитаемый тип IP")} options={options([["auto","Авто"],["ipv4","IPv4"],["ipv6","IPv6"],["ipv4_only","Только IPv4"]])} onChange={value=>update("ipType",value as Settings["ipType"])}/></label>
          <label className="settings-row"><span>{t("User-Agent")}</span><CustomSelect value={settings.userAgent} ariaLabel={t("User-Agent")} options={options([["chrome_windows","Chrome (Windows)"],["safari_macos","Safari (macOS)"],["safari_ios","Safari (iOS)"],["firefox_windows","Firefox (Windows)"],["chrome_android","Chrome (Android)"]])} onChange={value=>update("userAgent",value)}/></label>
          <label className="settings-row">
            <span>User-Agent 2</span>
            <CustomSelect value={settings.secondaryUserAgent} ariaLabel="User-Agent 2"
              options={options([["none", t("Выключен", "Off")], ["happ-android", "Happ (Android)"],
                ["happ-windows", "Happ (Windows)"], ["hiddify", "HiddifyNext"],
                ["clashmeta", "ClashMeta"], ["v2rayng", "v2rayNG"]])}
              onChange={value => update("secondaryUserAgent", value)} />
          </label>
        </div></section>
        <section className="settings-group"><h3>{t("Маршрутизация и Split Tunneling")}</h3><div className="settings-card"><div className="settings-block"><span>{t("Режим маршрутизации")}</span><div className="settings-segment"><button type="button" className={`px-2 py-2 text-sm ${settings.routing === "system" ? "selected" : ""}`} onClick={()=>update("routing","system")}>{t("Системный")}</button><button type="button" className={`px-2 py-2 text-sm ${settings.routing === "direct_apps" ? "selected" : ""}`} onClick={()=>update("routing","direct_apps")}>{t("Исключить")}</button><button type="button" className={`px-2 py-2 text-sm ${settings.routing === "vpn_apps" ? "selected" : ""}`} onClick={()=>update("routing","vpn_apps")}>{t("Только эти")}</button></div><p className="mt-2 text-sm opacity-70">{t(settings.routing === "system" ? "Весь трафик маршрутизируется по системным правилам" : settings.routing === "direct_apps" ? "Выбранные приложения и домены обходят VPN" : "Через VPN идут только выбранные приложения и домены")}</p></div><Toggle label={t("Обход РФ и локальных сайтов")} description={t("Домены .ru, .рф, .su и частные IP идут напрямую")} checked={settings.split_tunneling} onChange={value=>update("split_tunneling",value)}/>{settings.routing.endsWith("apps")&&<div className="settings-block"><div className="settings-copy"><strong>{t("Приложения")}</strong><small>{t("Добавьте имя процесса или путь к .exe")}</small></div><div className="flex items-center gap-2"><input className="h-11 min-w-0 flex-1 px-3.5" value={appPath} onChange={event=>setAppPath(event.target.value)} onKeyDown={event=>{if(event.key==="Enter"){event.preventDefault();addApp(appPath);setAppPath("");}}} placeholder="app.exe"/><button type="button" className="primary-action h-11 px-3.5 whitespace-nowrap flex items-center justify-center gap-1.5" onClick={()=>{addApp(appPath);setAppPath("")}}><Plus size={16}/>{t("Добавить")}</button><button type="button" className="primary-action h-11 px-3.5 whitespace-nowrap flex items-center justify-center gap-1.5" onClick={()=>setProcessPickerOpen(true)}><Search size={16}/>{t("Из процессов")}</button></div>{settings.apps.map(app=><div className="settings-row" key={app}><span className="truncate">{app}</span><button type="button" aria-label={t("Удалить")} onClick={()=>update("apps",settings.apps.filter(item=>item!==app))}><Trash2 size={15}/></button></div>)}
          <label htmlFor="route-domains">{t("Домены", "Domains")}</label>
          <div className="flex items-center gap-2">
            <input id="route-domains" className="min-w-0 flex-1" placeholder="example.org, example.com"
              value={domainInput} onChange={e => setDomainInput(e.target.value)}
              onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); addDomains(); } }} />
            <button type="button" className="primary-action" disabled={!domainInput.trim()} onClick={addDomains}>{t("Добавить")}</button>
          </div>
          {settings.domains.map(domain => <div className="settings-row" key={domain}>
            <span className="truncate">{domain}</span>
            <button type="button" aria-label={t("Удалить")} onClick={() => update("domains", settings.domains.filter(d => d !== domain))}><Trash2 size={15}/></button>
          </div>)}
        </div>}</div></section>
        <section className="settings-group"><h3>{t("Проверка соединения", "Connection tests")}</h3>
          <div className="settings-card">
            <label className="settings-row"><span>{t("Тип пинга", "Ping type")}</span>
              <CustomSelect value={settings.pingType} ariaLabel={t("Тип пинга", "Ping type")}
                options={options([["tcp","TCP"],["icmp","ICMP"],
                  ["get",t("Через прокси · GET","Via proxy · GET")],
                  ["head",t("Через прокси · HEAD","Via proxy · HEAD")]])}
                onChange={v => update("pingType", v as Settings["pingType"])} />
            </label>
            <label className="settings-row"><span>{t("Таймаут пинга", "Ping timeout")}</span>
              <CustomSelect value={String(settings.pingTimeout)} ariaLabel={t("Таймаут пинга", "Ping timeout")}
                options={[1,3,5,10].map(n => ({value:String(n),label:n + t(" с", " s")}))}
                onChange={v => update("pingTimeout", Number(v))} />
            </label>
            <NetworkTools flush={flushSettings} recover={recover} />
            <Toggle label={t("Спидтест после подключения", "Speed test on connect")}
              description={t("Cloudflare через VPN · около 6 МБ за тест", "Cloudflare via VPN · about 6 MB per test")}
              checked={settings.autoSpeedTest} onChange={v => update("autoSpeedTest",v)} />
          </div>
        </section>
        <section className="settings-group"><h3>{t("Подписки", "Subscriptions")}</h3><div className="settings-card">
          <button type="button" className="settings-row" onClick={() => setConverter(true)}>
            <span className="settings-copy">
              <span>{t("Преобразовать закрытую ссылку", "Convert a client link")}</span>
              <small>{t("Извлечь прямую ссылку из форматов Happ и других клиентов", "Extract a direct URL from Happ and other clients")}</small>
            </span>
            <ChevronRight size={17} aria-hidden="true" className="text-[var(--accent-text)]" />
          </button>
        </div></section>
        {converter && <LinkConverterModal onClose={() => setConverter(false)} onAdd={async input => {
          await flushSettings();
          await invoke("import_vpn_source", { input });
          window.dispatchEvent(new Event("altfy-subscription-imported"));
          window.dispatchEvent(new CustomEvent("altfy-toast", { detail: t("Подписка добавлена", "Subscription added") }));
        }} />}
        <section className="settings-group">
          <h3>{t("Безопасность", "Security")}</h3>
          <div className="settings-card">
            <AdminSession flush={flushSettings} />
            <Toggle label={t("Восстанавливать VPN при запуске")} checked={settings.autoConnect}
              description={t("Если при выходе VPN был включён, AltFy подключится к последнему серверу при следующем запуске. Автоподключение при входе в Windows настраивается отдельно.")}
              onChange={value => update("autoConnect", value)} />
            {settings.mode !== "tun" && <div className="settings-row">
              <span className="settings-copy"><small>{t("Для Kill Switch и защиты DNS и IPv6 нужен режим TUN.", "Kill Switch and DNS and IPv6 protection require TUN mode.")}</small></span>
              <button type="button" className="primary-action shrink-0" onClick={() => onModeChange("tun")}>{t("Включить TUN", "Enable TUN")}</button>
            </div>}
            <Toggle label="Kill Switch" disabled={settings.mode !== "tun"} checked={settings.killSwitch}
              description={t("При обрыве VPN блокирует новые подключения вне туннеля до отключения VPN или выхода из AltFy. Нужны права администратора. После подключения исключения маршрутизации не действуют.", "Blocks new connections outside the tunnel after a VPN failure until disconnect or app exit. Requires admin rights and overrides split routing on connect.")}
              onChange={value => update("killSwitch", value)} />
            <Toggle label={t("Строгая маршрутизация DNS и IPv6", "Strict DNS and IPv6 routing")}
              disabled={settings.mode !== "tun" || settings.killSwitch} checked={settings.strictTun || settings.killSwitch}
              description={settings.killSwitch ? t("Включена вместе с Kill Switch.", "Included with Kill Switch.") : t("При подключении направляет IPv6 в туннель и ограничивает DNS вне него.", "Routes IPv6 through TUN and restricts external DNS on connect.")}
              onChange={value => update("strictTun", value)} />
            <Toggle label={t("Не передавать HWID устройства")} checked={settings.hideHwid} onChange={value => update("hideHwid", value)} />
          </div>
        </section>
        <section className="settings-group"><h3>{t("Устройство и сброс")}</h3><div className="settings-card">
          <Backup flush={flushSettings} restore={restore} />
          <div className="settings-row">
            <div className="settings-copy min-w-0 flex-1"><span>HWID</span>
              <small className="select-text break-all">{showHwid ? hwid : "••••••••••••••••"}</small>
            </div>
            <button aria-label={showHwid ? t("Скрыть HWID","Hide HWID") : t("Показать HWID","Show HWID")}
              aria-pressed={showHwid} onClick={() => setShowHwid(v => !v)}>{showHwid ? <EyeOff size={16}/> : <Eye size={16}/>}</button>
            <button disabled={hwid === "—"} aria-label={t("Копировать HWID")} onClick={()=>void navigator.clipboard.writeText(hwid)}><Copy size={16}/></button>
          </div>
        </div></section>
        <div className="settings-actions"><button type="button" className="settings-reset" onClick={()=>setConfirmReset(true)}>{t("Сбросить настройки")}</button><button type="button" className="primary-action h-11 px-3.5 whitespace-nowrap flex items-center justify-center gap-1.5" onClick={onClose}>{t("Закрыть")}</button></div>
      </div>
    </div>
    {processPickerOpen&&createPortal(<div className="overlay fixed inset-0 z-[110] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm" onClick={()=>setProcessPickerOpen(false)}><div className="dialog process-picker" role="dialog" aria-modal="true" aria-label={t("Выбор процесса")} onClick={event=>event.stopPropagation()}><div className="dialog-heading"><h2>{t("Запущенные процессы")}</h2><button className="close-button" onClick={()=>setProcessPickerOpen(false)} aria-label={t("Закрыть")}><X size={18}/></button></div><input autoFocus value={processSearch} onChange={event=>setProcessSearch(event.target.value)} placeholder={t("Поиск процесса...")} /><div className="mt-3 max-h-[38vh] overflow-y-auto">{processes.filter(name=>name.toLowerCase().endsWith(".exe")&&name.toLowerCase().includes(processSearch.trim().toLowerCase())).map(name=><button key={name} type="button" className="flex w-full items-center justify-between px-3 py-2 text-left hover:bg-[var(--tint)]" onClick={()=>{addApp(name);setProcessPickerOpen(false);setProcessSearch("")}}><span className="truncate">{name}</span><Plus size={15}/></button>)}{!processes.length&&<p className="text-sm opacity-60">{t("Процессы не найдены")}</p>}</div></div></div>,document.body)}
    {confirmReset&&createPortal(<div className="overlay fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm" onClick={()=>setConfirmReset(false)}><div className="dialog w-full max-w-[340px] rounded-3xl p-6" role="alertdialog" aria-modal="true" onClick={event=>event.stopPropagation()}><h2>{t("Сбросить настройки")}</h2><p>{t("Вы уверены, что хотите сбросить все настройки?")}</p><div className="dialog-actions"><button onClick={()=>setConfirmReset(false)}>{t("Отмена")}</button><button className="settings-reset" onClick={reset}>{t("Сбросить")}</button></div></div></div>,document.body)}
  </div>;
}
