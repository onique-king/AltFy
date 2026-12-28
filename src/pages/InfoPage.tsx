import { useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useLanguage } from "../i18n/translations";
import AltFyWordmark from "../components/AltFyWordmark";
import { Check, Copy, ExternalLink, Heart, RefreshCw, Star, Terminal, Trash2, X } from "lucide-react";
import "./InfoPage.css";

type EngineLog = { engine?: string; stream?: string; message?: string };
type Local = { installed: boolean; version: string | null };
type Inventory = { app: string } & Record<string, Local>;
type CheckResult = { latest?: string; error?: string };
type Progress = { name: string; message: string; done: boolean };

const components = [
  { id: "sing-box.exe", name: "sing-box", ru: "VPN и туннель TUN", en: "VPN and TUN" },
  { id: "winws.exe", name: "Zapret / Flowseal", ru: "Стратегии обхода DPI", en: "DPI strategies" },
  { id: "ciadpi.exe", name: "ByeDPI", ru: "Обработка пакетов", en: "Packet processing" },
  { id: "tg-ws-proxy.exe", name: "tg-ws-proxy", ru: "Прокси для Telegram", en: "Telegram proxy" },
];

function newer(remote: string, local: string) {
  return remote.localeCompare(local, "en", { numeric: true }) > 0;
}

export default function InfoPage({ active }: { active: boolean }) {
  const [open, setOpen] = useState(false), [copied, setCopied] = useState(false);
  const [logLines, setLogLines] = useState<string[]>([]);
  const [inventory, setInventory] = useState<Inventory>();
  const [checks, setChecks] = useState<Record<string, CheckResult>>({});
  const [progress, setProgress] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string,string>>({});
  const [checked, setChecked] = useState("");
  const pendingRefresh = useRef<Promise<void> | null>(null);
  const verifiedAt = useRef(0);
  const [verifying, setVerifying] = useState(true);
  const [updating, setUpdating] = useState("");
  const [signed, setSigned] = useState(false);
  useEffect(() => {
    void invoke<boolean>("updates_configured").then(setSigned).catch(() => {});
  }, []);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const logRef = useRef<HTMLPreElement>(null);
  const { language } = useLanguage();
  const en = language === "en";
  const logText = logLines.join("\n");
  const toast = (message: string) => window.dispatchEvent(new CustomEvent("altfy-toast", { detail: message }));
  const refresh = (changed = false) => {
    if (pendingRefresh.current && !changed) return pendingRefresh.current;
    const request = invoke<Inventory>("get_binary_status", { quick: false })
      .then(result => {
        if (pendingRefresh.current !== request) return;
        verifiedAt.current = Date.now();
        setInventory(result);
      })
      .catch(e => { if (pendingRefresh.current === request) toast(String(e)); })
      .finally(() => {
        if (pendingRefresh.current === request) {
          pendingRefresh.current = null;
          setVerifying(false);
        }
      });
    pendingRefresh.current = request;
    return request;
  };
  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    // Show file presence immediately, then verify the version stamps off the UI thread.
    invoke<Inventory>("get_binary_status", { quick: true })
      .then(result => { if (!disposed) setInventory(previous => previous ?? result); })
      .catch(() => {}) // The full scan reports errors.
      .finally(() => { if (!disposed && !verifiedAt.current) void refresh(); });
    return () => { disposed = true; };
  }, []);
  useEffect(() => {
    if (active && isTauri() && Date.now() - verifiedAt.current > 60_000) void refresh();
  }, [active]);
  useEffect(() => {
    if (!isTauri()) return;
    const logs = listen<EngineLog | string>("engine-log", ({ payload }) => {
      const entry = typeof payload === "string" ? { message: payload } : payload;
      const message = entry?.message?.trim();
      if (!message) return;
      const time = new Date().toLocaleTimeString([], { hour12: false });
      const engine = entry.engine || "engine";
      const stream = entry.stream ? `/${entry.stream}` : "";
      setLogLines(previous => [...previous.slice(-999), `[${time}] [${engine}${stream}] ${message}`]);
    });
    const downloads = listen<Progress>("download-progress", ({ payload }) => {
      setProgress(old => ({ ...old, [payload.name]: payload.done ? "" : payload.message }));
      if (payload.done) void refresh(true);
    });
    return () => {
      for (const listener of [logs,downloads]) void listener.then(stop => stop()).catch(() => {});
    };
  }, []);
  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [logLines, open]);
  useEffect(() => { if (!open) return; const close = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); }; window.addEventListener("keydown", close); return () => window.removeEventListener("keydown", close); }, [open]);

  const checkUpdates = async () => {
    setCheckingUpdate(true);
    setErrors({});
    setChecks({});
    try {
      await Promise.all([refresh(), ...["app", ...components.map(c => c.id)].map(async id => {
        let result: CheckResult;
        try {
          const latest = await invoke<string>("check_app_updates", { name: id === "app" ? null : id });
          result = { latest };
        } catch (e) { result = { error: String(e) }; }
        setChecks(old => ({ ...old, [id]: result }));
      })]);
      setChecked(new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
    } finally { setCheckingUpdate(false); }
  };

  const available = components.filter(({id}) => {
    const version = inventory?.[id]?.version, latest = checks[id]?.latest;
    return version && latest && newer(latest, version);
  });
  const install = async (items: typeof components) => {
    try {
      for (const { id, name } of items) {
        setUpdating(id);
        setErrors(old => ({ ...old, [id]: "" }));
        try {
          await invoke("update_binary", { name: id });
          await refresh();
          toast(en ? `${name} installed` : `${name} установлен`);
        } catch (e) {
          setErrors(old => ({ ...old, [id]: String(e) }));
        }
      }
    } finally { setUpdating(""); }
  };
  const busy = checkingUpdate || !!updating || Object.values(progress).some(Boolean);
  const github = (path = "") => void invoke("open_external_url", { url: "https://github.com/onique-king/AltFy" + path }).catch(e => toast(String(e)));
  const app = checks.app;
  return <section className="info-page">
    <div className="card about-card p-4 text-center">
      <AltFyWordmark />
      <p className="info-caption">{inventory ? "v" + inventory.app : "…"}</p>
      <div className="my-3 flex items-center gap-3 text-xs font-bold text-[var(--accent-text)]">
        <button className="flex items-center gap-1" onClick={() => github()}><ExternalLink size={14}/> GitHub</button>
        <button className="github-star" onClick={() => github()}>
          <Star size={18} aria-hidden="true" />
          <span>{en ? "Support with a star on GitHub" : "Поддержать звездой на GitHub"}</span>
        </button>
      </div>
      <button className="secondary-action" onClick={checkUpdates} disabled={busy}>
        <RefreshCw size={14} className={checkingUpdate ? "animate-spin" : ""}/>
        {checkingUpdate ? en ? "Checking…" : "Проверка…" : en ? "Check for updates" : "Проверить обновления"}
      </button>
      {app?.error && <p className="core-error">{app.error}</p>}
      {inventory && app?.latest && (newer(app.latest,inventory.app)
        ? <button className="core-link mt-2" onClick={() => signed
            ? window.dispatchEvent(new CustomEvent("altfy-update", { detail: app.latest }))
            : github("/releases/latest")}>{signed ? en ? "Update" : "Обновить" : en ? "Download" : "Скачать"} AltFy v{app.latest}</button>
        : <p className="info-caption">{en ? "AltFy is up to date" : "Установлена последняя версия AltFy"}</p>)}
    </div>
    <div className="card core-list p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[15px] font-semibold">{en ? "Components and cores" : "Компоненты и ядра"}</h2>
        {available.length > 0 && <button className="core-link" disabled={busy} onClick={() => void install(available)}>
          {en ? "Update all" : "Обновить все"} ({available.length})
        </button>}
      </div>
      <p className="info-caption mb-2">{checkingUpdate ? (en ? "Checking GitHub…" : "Проверяем GitHub…")
        : checked ? (en ? "Last check " : "Последняя проверка в ") + checked
        : en ? "Check AltFy and all four cores together" : "Общая проверка для AltFy и всех четырёх ядер"}</p>
      {components.map(component => {
        const {id, name} = component;
        const local = inventory?.[id], latest = checks[id]?.latest;
        const error = errors[id] || checks[id]?.error;
        const pending = updating === id || !!progress[id];
        const update = available.includes(component);
        const current = local?.version && latest && !update;
        const action = !local?.installed ? en ? "Install" : "Установить"
          : update ? en ? "Update" : "Обновить" : en ? "Reinstall" : "Переустановить";
        return <div key={id} className="core-row">
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <strong>{name}</strong>
              <p className="info-caption">{en ? component.en : component.ru}</p>
            </div>
            <button className="core-action" disabled={!local || busy} onClick={() => void install([component])}
              aria-label={action + " " + name}>
              {pending && <RefreshCw size={13} className="animate-spin"/>}
              {pending ? en ? "Installing…" : "Установка…" : action}
            </button>
          </div>
          <div className="core-state" aria-live="polite">
            {pending ? progress[id] : <>
              <span>{!local ? "…" : !local.installed ? en ? "Not installed" : "Не установлен"
                : local.version ? "v" + local.version
                : verifying ? en ? "Installed · checking version…" : "Установлен · проверяем версию…"
                : en ? "Installed · version unknown" : "Установлен · версия неизвестна"}</span>
              {current ? <span className="core-current"><Check size={12}/>{en ? "Up to date" : "Актуально"}</span>
                : latest && <span className="core-latest">→ v{latest}</span>}
            </>}
          </div>
          {error && <p className="core-error">{error}</p>}
        </div>;
      })}
    </div>
    <button className="primary-action" onClick={() => { setCopied(false); setOpen(true); }}><Terminal size={16} />{en ? "Live core log" : "Журнал работы"}</button>
    <div className="card flex items-center gap-3 p-4"><span className="icon-box"><Heart size={18} /></span><div><strong className="text-xs">{en ? "Support the project" : "Поддержать проект"}</strong><p className="mt-1 text-xs text-[var(--muted)]">{en ? "Thank you for supporting AltFy!" : "Спасибо за поддержку AltFy!"}</p></div></div>
    {open && <div className="overlay fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm" onClick={() => setOpen(false)}><div className="dialog log-dialog" role="dialog" aria-modal="true" aria-labelledby="log-title" onClick={e => e.stopPropagation()}><div className="dialog-heading"><h2 id="log-title">{en ? "Live core log" : "Журнал работы"}</h2><button className="close-button" onClick={() => setOpen(false)} aria-label={en ? "Close" : "Закрыть"}><X size={20} /></button></div><p className="mt-2 text-xs text-[var(--muted)]">{en ? "sing-box, winws / winws2, ciadpi.exe and tg-ws-proxy.exe" : "sing-box, winws / winws2, ciadpi.exe и tg-ws-proxy.exe"}</p><pre ref={logRef} className="my-4 max-h-72 min-h-28 overflow-auto whitespace-pre-wrap rounded-xl bg-[var(--bg)] p-3 text-xs leading-relaxed select-text">{logText || (en ? "Waiting for engine logs…" : "Ожидание логов от ядер…")}</pre><div className="flex gap-2"><button className="dpi-primary" onClick={async () => { try { await navigator.clipboard.writeText(logText); setCopied(true); } catch { setCopied(false); } }} disabled={!logText}>{copied ? <Check size={16} /> : <Copy size={16} />}{copied ? en ? "Copied" : "Скопировано" : en ? "Copy log" : "Копировать лог"}</button><button className="dpi-primary" onClick={() => { setLogLines([]); setCopied(false); }} disabled={!logText}><Trash2 size={16} />{en ? "Clear" : "Очистить"}</button></div></div></div>}
  </section>;
}
