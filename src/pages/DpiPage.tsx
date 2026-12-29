import { requestAdmin } from "../permissions";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Check, Play, Sparkles, Settings2, Globe, Wrench, RefreshCw, ChevronDown, Cpu, FileText, Shield, Activity, Copy } from "lucide-react";
import CustomSelect from "../components/CustomSelect";
import { useLanguage } from "../i18n/translations";
import "./DpiPage.css";

export type DpiStrategy = { id: string; name: string; engine: string; ping: number; services: number; args: string };
const DPI_TARGET_COUNT = 12;
type ScanProgress = { id: string; name: string; index: number; total: number; progress: number; services_ok: number; services_total: number; avg_ping_ms: number; phase: "start" | "done" | "finished"; best_id?: string; best_name?: string; best_index?: number; error?: string };
type Props = { byedpi: boolean; setByedpi: (enabled: boolean) => void; onComponents: () => void; strategies: DpiStrategy[]; onStrategiesChange: React.Dispatch<React.SetStateAction<DpiStrategy[]>>; activeId: string; onActiveChange: (id: string) => void; autoSelect: boolean; onAutoSelectChange: (value: boolean) => void; enabled: boolean; onEnabledChange: (enabled: boolean) => void };
export default function DpiPage({ byedpi, setByedpi, onComponents, strategies, onStrategiesChange, activeId, onActiveChange, autoSelect, onAutoSelectChange, enabled, onEnabledChange }: Props) {
  const { t: translate } = useLanguage();
  const [testing, setTesting] = useState(false), [progress, setProgress] = useState(0);
  const [current, setCurrent] = useState(""), [live, setLive] = useState<Record<string,{ping:number;services:number}>>({});
  const [expanded, setExpanded] = useState(false), [hasScanned, setHasScanned] = useState(()=>strategies.some(item=>item.services>0));
  const [panel, setPanel] = useState<"options"|"dns"|"manual"|null>(null);
  const [game, setGame] = useState("Disable"), [ipset, setIpset] = useState("none"), [dns, setDns] = useState("dhcp");
  const [dnsInterface, setDnsInterface] = useState(""), [currentDns, setCurrentDns] = useState("dhcp");
  useEffect(() => {
    if (!isTauri() || panel !== "dns") return;
    setDnsInterface("");
    let active = true;
    void invoke<{ interface: string; address: string | null }>("get_system_dns").then(result => {
      if (!active) return;
      setDnsInterface(result.interface);
      setCurrentDns(result.address || "dhcp");
      setDns(result.address || "dhcp");
    }).catch(error => { if (active) notify(String(error)); });
    return () => { active = false; };
  }, [panel]);
  useEffect(() => { try { const saved = JSON.parse(localStorage.getItem("altfy-dpi-options") || "{}"); if (["Disable", "TCP and UDP", "TCP only", "UDP only"].includes(saved.game)) setGame(saved.game); if (["none", "loaded", "any"].includes(saved.ipset)) setIpset(saved.ipset); } catch {} }, []);
  useEffect(() => { try { localStorage.setItem("altfy-dpi-options", JSON.stringify({ game, ipset })); } catch {} }, [game, ipset]);
  const items = [...strategies].sort((a,b)=>b.services-a.services||a.ping-b.ping);
  const selected = items.find(item=>item.id===activeId);
  const engines = [enabled && "Zapret", byedpi && "ByeDPI"].filter(Boolean).join(" + ");
  const [driverReport, setDriverReport] = useState("");
  const visibleItems = expanded ? items : items.slice(0,3);
  const t = (ru:string, english:string) => translate(ru, english);
  const notify = (message:string) => window.dispatchEvent(new CustomEvent("altfy-toast",{detail:message}));
  const telemetry = [
    { icon: Cpu, label: t("Движок","Engine"), value: engines || t("Отключено","Off"), active: !!engines },
    { icon: FileText, label: t("Профиль","Profile"), value: selected?.name || "general.bat" },
    { icon: Shield, label: "WinDivert", value: driverReport || t("Нет данных","No data") },
  ];
  const result = selected && (live[selected.name] ?? (hasScanned ? selected : undefined));
  const diagnostic = testing
    ? `${t("Сканирование","Scanning")} · ${progress}%`
    : result
      ? `${result.services}/${DPI_TARGET_COUNT} • ${result.ping > 0 ? result.ping + " " + t("мс","ms") : "—"}`
      : t("Нет результатов","No results");
  const copyDiagnostics = async () => {
    const lines = telemetry.map(({ label, value }) => `${label}: ${value}`);
    try {
      await navigator.clipboard.writeText([...lines, diagnostic].join("\n"));
      notify(t("Диагностика скопирована","Diagnostics copied"));
    } catch {
      notify(t("Не удалось скопировать диагностику","Could not copy diagnostics"));
    }
  };
  const action = async (name:string,args?:Record<string,unknown>) => {
    try {
      if (name === "start_zapret" && !await requestAdmin("Zapret", t)) return;
      const payload = name === "start_zapret" ? { ...args, gameFilter: args?.gameFilter ?? game, ipsetFilter: args?.ipsetFilter ?? ipset } : args;
      const result = await invoke<string>(name,payload);
      if (name === "start_zapret" || name === "stop_dpi") onEnabledChange(name === "start_zapret");
      if (name === "start_byedpi_auto" || name === "stop_byedpi") setByedpi(name === "start_byedpi_auto");
      if (name === "repair_windivert") setDriverReport(result || t("Восстановление завершено","Repair completed"));
      notify(result || t("Готово","Done"));
    } catch(error) {
      if (name === "repair_windivert" || /windivert/i.test(String(error))) setDriverReport(String(error));
      notify(String(error));
    }
  };
  const applyDns = async (value:string) => { try { await invoke("set_system_dns",{interface:dnsInterface,address:value==="dhcp"?null:value==="xbox"?"176.103.130.130":value}); notify(t("DNS применён","DNS applied")); return true; } catch(error) { notify(String(error)); return false; } };
  const changeGame = (value:string) => { setGame(value); if (enabled) void action("start_zapret",{preset:items.find(x=>x.id===activeId)?.name||"general.bat",gameFilter:value,ipsetFilter:ipset}); };
  const changeIpset = (value:string) => { setIpset(value); if (enabled) void action("start_zapret",{preset:items.find(x=>x.id===activeId)?.name||"general.bat",gameFilter:game,ipsetFilter:value}); };
  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    const subscription = listen<{ message: string }>("engine-error", ({ payload }) => {
      if (disposed || !payload?.message) return;
      if (/windivert/i.test(payload.message)) setDriverReport(payload.message);
      if (!testing) notify(payload.message);
    });
    return () => {
      disposed = true;
      void subscription.then(stop => stop()).catch(() => {});
    };
  }, [testing]);
  useEffect(() => { if(!testing)return; let disposed=false; let unlisten:(()=>void)|undefined; setProgress(0);setCurrent("");setLive({});
    void listen<ScanProgress>("dpi-scan-progress",({payload})=>{ if(disposed)return; setCurrent(payload.name); setProgress(payload.progress); if(payload.phase==="start")return; setLive(v=>({...v,[payload.name]:{ping:payload.avg_ping_ms,services:payload.services_ok}})); if(payload.phase==="done")onStrategiesChange(previous=>previous.map(item=>item.id===payload.id?{...item,ping:payload.avg_ping_ms,services:payload.services_ok}:item)); if(payload.phase==="finished"){ setProgress(100); setTesting(false); setHasScanned(true); if(autoSelect&&payload.best_id)onActiveChange(payload.best_id); } }).then(fn=>{ if(disposed)fn(); else unlisten=fn; }).catch(()=>{});
    invoke<string[]>("list_zapret_presets").then(found=>{ if(disposed)return; const names=found.map(name=>({id:name.replace(/\.bat$/i,"").toLowerCase(),name:name.split(/[\\/]/).pop()||name,engine:"Zapret",ping:0,services:0,args:""})); if(names.length)onStrategiesChange(previous=>{const byName=new Map(previous.map(item=>[item.id,item])); return names.map(item=>({...item,...byName.get(item.id)}));}); }).catch(()=>{});
    void invoke<{ best?: { id: string } | null; launch_failed?: boolean }>("scan_dpi_strategies").then(result => {
      if (disposed) return;
      setProgress(100);
      setHasScanned(true);
      if (result.launch_failed) {
        notify(t("Лучшая стратегия не запустилась. Попробуйте другую. Подробности в журнале.", "Could not start the best preset. Try another one. See the log for details."));
      } else if (!result.best) {
        notify(t("Ни одна стратегия не прошла проверку. Подробности в журнале.", "No preset passed the checks. See the log for details."));
      } else if (autoSelect) onActiveChange(result.best.id);
    }).catch(error=>{ if(disposed)return; notify(String(error)); }).finally(() => { if (!disposed) setTesting(false); });
    return ()=>{ disposed=true; unlisten?.(); }; },[testing]);
  const toggleEngine = async (engine: "zapret" | "byedpi", value: boolean) => {
    if (engine === "byedpi") return action(value ? "start_byedpi_auto" : "stop_byedpi");
    if (!value) return action("stop_dpi");
    return action("start_zapret", { preset: items.find(item => item.id === activeId)?.name || "general.bat" });
  };
  const startScan = async () => {
    try {
      if (!await requestAdmin("Zapret", t)) return;
      setProgress(0);
      setTesting(true);
    } catch (error) {
      notify(String(error));
    }
  };
  const card=(label:string,icon:React.ReactNode,onClick:()=>void,active=false)=><button className={`card dpi-tile ${active?"selected":""}`} onClick={onClick}>{icon}<span>{label}</span></button>;
  const engineCard=(label:string,mark:string,on:boolean,onToggle:(value:boolean)=>void)=><div className={`card dpi-engine ${on?"selected":""}`}><span className="dpi-tile-mark">{mark}</span><span className="dpi-engine-label">{label}</span><button className={`switch ${on?"on":""}`} role="switch" aria-checked={on} aria-label={label} onClick={()=>onToggle(!on)}><span/></button></div>;
  return <section className="dpi-page items-stretch !max-w-[1040px] mx-auto">
    <div className="dpi-column flex flex-col h-full">
    <div className="dpi-section-label">{t("НАСТРОЙКА","SETUP")}</div>
    <div className="card dpi-test-card"><div className="dpi-test-heading"><span className="icon-box"><Sparkles size={18}/></span><span><strong>{t("Тест конфигураций","Configuration test")}</strong><small>{t("Подбор стратегии Zapret","Find a working Zapret preset")}</small></span></div>
      <label className="dpi-auto"><span>{t("Автоподбор по скорости","Auto-select by speed")}</span><button className={`switch ${autoSelect?"on":""}`} role="switch" aria-checked={autoSelect} onClick={()=>onAutoSelectChange(!autoSelect)}><span/></button></label>
      <div className="dpi-progress" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}><i style={{width:`${progress}%`}}/></div>
      <button className="dpi-primary" disabled={testing} onClick={startScan}><Play size={15}/>{testing?t(`Сканирование ${progress}%`,`Scanning ${progress}%`):t("Начать сканирование","Start scan")}</button>
      {testing&&<div className="dpi-scan-live"><span>{t(`Проверяем: ${current||"…"}`,`Testing: ${current||"…"}`)}</span><b>{progress}%</b></div>}
    </div>
    <div className="dpi-tiles">{engineCard("Zapret","Z",enabled,v=>void toggleEngine("zapret",v))}{engineCard("ByeDPI","B",byedpi,v=>void toggleEngine("byedpi",v))}</div>
    <div className="dpi-tiles">{card(t("Настройки","Settings"),<Settings2 size={17}/>,()=>setPanel("options"))}{card(t("DNS","DNS"),<Globe size={17}/>,()=>{setDnsInterface("");setPanel("dns");})}</div>
    <section className="card dpi-core-status flex flex-col justify-between">
      <h2 className="text-sm font-semibold">{t("Состояние ядра DPI","DPI core status")}</h2>
      <dl className="grid flex-1 grid-cols-3 gap-2">
        {telemetry.map(({ icon: Icon, label, value, active }) => (
          <div key={label} className="flex flex-col justify-center min-w-0 rounded-lg border border-[var(--border)] bg-[var(--subtle)] px-2.5 py-2.5">
            <dt className="flex items-center gap-1.5 text-xs font-medium">
              <Icon size={14} className="shrink-0 text-[var(--accent-text)]" aria-hidden="true" />
              {label}
            </dt>
            <dd title={value} className="mt-2 flex items-center gap-1.5 font-mono text-xs text-[var(--muted)]">
              {active && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />}
              <span className="truncate">{value}</span>
            </dd>
          </div>
        ))}
      </dl>
      <div className="mt-auto flex items-center justify-between gap-2 text-xs">
        <span className="flex items-center gap-2 font-mono tabular-nums" title={t("Последний тест профиля","Last profile test")}>
          <Activity size={14} className="text-[var(--accent)]" aria-hidden="true" />{diagnostic}
        </span>
        <button type="button" onClick={copyDiagnostics} title={t("Скопировать диагностику","Copy diagnostics")}
          className="secondary-action !min-h-0 !px-3 !py-1.5 !text-xs">
          <Copy size={14} aria-hidden="true" />{t("Копировать","Copy")}
        </button>
      </div>
    </section>
    </div>
    <div className="dpi-column">
    <div className="dpi-section-label">{t("СТРАТЕГИИ ZAPRET","ZAPRET STRATEGIES")}</div>
    {!items.length&&!selected&&!hasScanned?<div className="card dpi-empty">{t("Запустите сканирование для проверки стратегий.","Strategies have not been tested yet — start a scan")}</div>:<><div className="dpi-strategy-list">{visibleItems.map(item=><article className={`card dpi-strategy ${activeId===item.id?"chosen":""}`} key={item.id}><button className="dpi-strategy-main" onClick={()=>onActiveChange(item.id)}><span className="dpi-check">{activeId===item.id&&<Check size={14}/>}</span><span className="dpi-strategy-copy text-left"><strong title={item.name}>{item.name}</strong><small>{t("Пинг","Ping")}: {live[item.name]?.ping ?? item.ping} {t("мс","ms")} • {t("Тесты","Tests")}: {live[item.name]?.services ?? item.services}/{DPI_TARGET_COUNT}</small></span>{activeId===item.id&&<span className="dpi-best">{enabled?t("РАБОТАЕТ","RUNNING"):t("ВЫБРАНА","SELECTED")}</span>}</button><button className={`secondary-action dpi-apply shrink-0 ${activeId===item.id&&enabled?"opacity-60":""}`} disabled={activeId===item.id&&enabled} onClick={()=>{onActiveChange(item.id);if(!enabled)void toggleEngine("zapret",true);}}>{activeId===item.id&&enabled?t("Активно","Active"):t("Запустить","Start")}</button></article>)}</div>{items.length>3&&<button className="dpi-expand" onClick={()=>setExpanded(value=>!value)}>{expanded?t("Свернуть","Show less"):t(`Показать все (${items.length})`,`Show all (${items.length})`)}<ChevronDown size={14} className={expanded?"rotated":""}/></button>}</>}
    <div className="dpi-section-label">{t("ОБСЛУЖИВАНИЕ","MAINTENANCE")}</div><div className="card dpi-maintenance"><div><span>Zapret</span><small>winws.exe</small></div><div><span>ByeDPI</span><small>ciadpi.exe</small></div><button className="dpi-maintenance-button" onClick={onComponents}><RefreshCw size={14}/>{t("Обновить компоненты","Update components")}</button><button className="dpi-maintenance-button" onClick={()=>setPanel("manual")}><Settings2 size={14}/>{t("Ручная настройка","Manual setup (system)")}</button><button className="dpi-maintenance-button" onClick={()=>void action("repair_windivert")}><Wrench size={14}/>{t("Исправить","Repair")}</button></div>
    </div>
    {panel&&createPortal(<div className="overlay fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4" onClick={()=>setPanel(null)}><div className="dialog dpi-dialog" role="dialog" aria-modal="true" onClick={e=>e.stopPropagation()}><h2>{panel==="options"?t("Опции Zapret","Zapret options"):panel==="dns"?t("Системный DNS","System DNS"):t("Ручная настройка","Manual setup")}</h2>{panel==="options"?<><label>{t("Game Filter","Game Filter")}<CustomSelect value={game} ariaLabel="Game Filter" options={["Disable","TCP and UDP","TCP only","UDP only"].map(value=>({value,label:value}))} onChange={changeGame}/></label><label>IPSet Filter<CustomSelect value={ipset} ariaLabel="IPSet Filter" options={["none","loaded","any"].map(value=>({value,label:value}))} onChange={changeIpset}/></label><button className="dpi-primary" onClick={()=>void action("update_ipset")}>{t("Обновить список IPSet","Update IPSet List")}</button><button className="dpi-primary" onClick={()=>void action("update_hosts")}>{t("Обновить файл hosts","Update Hosts File")}</button></>:panel==="dns"?<><label>{t("DNS-сервер","DNS server")}<CustomSelect value={dns} ariaLabel={t("DNS-сервер","DNS server")} options={[["dhcp","Системный (DHCP)"],["xbox","Xbox-DNS.ru"],["1.1.1.1","Cloudflare DNS (1.1.1.1)"],["8.8.8.8","Google Public DNS (8.8.8.8)"],["77.88.8.8","Yandex.DNS (77.88.8.8)"],["94.140.14.14","AdGuard DNS (94.140.14.14)"]].map(([value,label])=>({value,label}))} onChange={setDns}/></label><small>{t("Текущий DNS","Current DNS")}: {currentDns === "dhcp" ? "DHCP" : currentDns} {dnsInterface && `· ${dnsInterface}`}</small><button className="dpi-primary" disabled={!dnsInterface} onClick={()=>void (async()=>{const ok=await applyDns(dns);if(ok)setCurrentDns(dns);})()}>{t("Применить DNS","Apply DNS")}</button><button className="dpi-primary" disabled={!dnsInterface} onClick={()=>{setDns("dhcp");void applyDns("dhcp").then(ok=>{if(ok)setCurrentDns("dhcp");});}}>{t("Сбросить все настройки DNS","Reset all DNS settings")}</button></>:<><label>{t("Флаги Zapret","Zapret flags")}<textarea placeholder="--dpi-desync=fake --dpi-ttl=5"/></label><button className="dpi-primary" onClick={()=>void action("start_zapret",{preset:items.find(x=>x.id===activeId)?.name||"general.bat"})}>{t("Запустить системный режим","Start system mode")}</button></>}<button className="dpi-close" onClick={()=>setPanel(null)}>{t("Закрыть","Close")}</button></div></div>,document.body)}
  </section>;
}
