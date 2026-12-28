import { useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { ArrowRight, Check, Send, Shield } from "lucide-react";
import { useLanguage } from "../i18n/translations";
import type { DpiStrategy } from "../pages/DpiPage";
import TgProxyPage from "../pages/TgProxyPage";
import AltFyWordmark from "./AltFyWordmark";
import "./FirstRun.css";

const key = "altfy-first-run";
export function needsSetup() {
  try {
    const status = localStorage.getItem(key);
    // Older versions saved settings on startup, before this wizard existed.
    return status === "pending" || (!status && !localStorage.getItem("altfy-settings"));
  } catch { return false; }
}

export function saveSetup(value: "pending" | "done") {
  try { localStorage.setItem(key, value); } catch { /* Continue without persistence. */ }
}

type Result = { name: string; id: string; avg_ping_ms: number; services_ok: number };
type DpiState = { zapret_running: boolean; preset: string | null; services_total: number };
type Props = {
  onFinish: () => void;
  onScan: (items: DpiStrategy[], id: string) => void;
  tgEnabled: boolean;
  tgPending: boolean;
  onTg: (enabled: boolean) => Promise<boolean>;
  onPort: (port: number) => void;
};

export default function FirstRun({ onFinish, onScan, tgEnabled, tgPending, onTg, onPort }: Props) {
  const { t } = useLanguage();
  const [step, setStep] = useState(0);
  const [progress, setProgress] = useState<{ name: string; progress: number } | null>(null);
  const [strategies, setStrategies] = useState<DpiStrategy[]>([]);
  const [selected, setSelected] = useState<DpiStrategy>();
  const [total, setTotal] = useState(0);
  const [applying, setApplying] = useState(false);
  const choices = strategies.filter(item => item.services > 0);
  const choosing = step === 1 && !!selected;
  const canceled = useRef(false);
  const [error, setError] = useState("");
  const [canceling, setCanceling] = useState(false);
  const cancelScan = async () => {
    canceled.current = true;
    setCanceling(true);
    try { await invoke("cancel_dpi_scan"); } catch { try { await invoke("stop_dpi"); } catch { /* Continue to the next step. */ } }
    setProgress(null);
    setStep(2);
  };
  const scan = async () => {
    canceled.current = false;
    setCanceling(false);
    setError("");
    setProgress({ name: t("Подготовка компонентов", "Preparing components"), progress: 0 });
    let stop: (() => void) | undefined;
    try {
      if (!await invoke<boolean>("is_elevated")) {
        if (window.confirm(t("Для проверки WinDivert нужны права администратора. Перезапустить AltFy?", "WinDivert requires administrator access. Restart AltFy?"))) {
          await invoke("restart_elevated");
        }
        return;
      }
      stop = await listen<{ name: string; progress: number }>("dpi-scan-progress", event => {
        if (!canceled.current) setProgress(event.payload);
      });
      if (canceled.current) return;
      const { best, results, launch_failed } = await invoke<{ best: Result | null; results: Result[]; launch_failed?: boolean }>("scan_dpi_strategies");
      if (canceled.current) return;
      const state = await invoke<DpiState>("get_dpi_state");
      if (canceled.current) return;
      if (!best?.services_ok) {
        if (state.zapret_running) await invoke("stop_dpi");
        setError(t("Сервисы не ответили. Проверьте подключение и повторите тест.", "No services responded. Check your connection and retry."));
      } else {
        // The scanner ranks results by reachability, then latency.
        const items = results.map(item => ({
          id: item.id, name: item.name, engine: "Zapret", args: "",
          ping: item.avg_ping_ms, services: item.services_ok,
        }));
        setStrategies(items);
        setSelected(items[0]);
        setTotal(state.services_total);
        if (launch_failed) setError(t("Не удалось запустить лучшую стратегию. Повторите запуск или выберите другую.", "Could not start the best preset. Retry or choose another."));
        else if (state.zapret_running && state.preset === best.name) onScan(items, best.id);
      }
    } catch (reason) {
      setError(String(reason));
    } finally {
      stop?.();
      setProgress(null);
    }
  };
  const applySelection = async () => {
    if (!selected || applying) return;
    setApplying(true);
    setError("");
    try {
      let state = await invoke<DpiState>("get_dpi_state");
      if (!state.zapret_running || state.preset !== selected.name) {
        let options: { game?: string; ipset?: string } = {};
        try { options = JSON.parse(localStorage.getItem("altfy-dpi-options") || "{}") ?? {}; }
        catch { /* Use the same defaults as startup. */ }
        await invoke("start_zapret", { preset: selected.name, gameFilter: options.game, ipsetFilter: options.ipset });
        state = await invoke<DpiState>("get_dpi_state");
      }
      if (!state.zapret_running || state.preset !== selected.name) {
        setError(t("Не удалось запустить стратегию. Попробуйте другую.", "Could not start this preset. Try another one."));
        return;
      }
      onScan(strategies, selected.id);
      setStep(2);
    } catch (reason) {
      setError(String(reason));
    } finally { setApplying(false); }
  };
  const Icon = step === 1 ? Shield : Send;
  return <section className="setup-stage">
    <div key={step} className="setup-panel">
      {step > 0 && <div className="setup-top">
        <AltFyWordmark />
        <span>{step} / 2 <i/><i className={step === 2 ? "complete" : ""}/></span>
      </div>}
      {!choosing && <div className={`setup-symbol ${step === 0 ? "setup-brand-symbol" : ""}`}>
        {step === 0 ? <AltFyWordmark /> : <Icon size={28} strokeWidth={1.7}/>}
      </div>}
      {step === 0 && <>
        <h1>{t("Добро пожаловать", "Welcome")}</h1>
        <p>{t("Подберём стратегию DPI для вашей сети и настроим Telegram. Любой шаг можно пропустить.", "Find a DPI preset for your network and set up Telegram. You can skip either step.")}</p>
        <button className="setup-primary" onClick={() => setStep(1)}>{t("Первичная настройка", "Initial setup")}<ArrowRight size={17}/></button>
        <button className="setup-skip" onClick={onFinish}>{t("Пропустить", "Skip")}</button>
      </>}
      {step === 1 && <>
        <h1>{choosing ? t("Выбор стратегии DPI", "Choose a DPI preset") : t("Подбор стратегии DPI", "DPI preset selection")}</h1>
        {choosing ? <p>{choices.length === 1 ? t("Проверку прошла одна стратегия.", "One preset passed the test.") :
          t("Сначала показаны стратегии с наибольшим числом доступных сервисов и меньшим пингом.", "Sorted by services reached, then by latency.")}</p> :
          <p>{t("AltFy проверит доступность сервисов и задержку, затем включит лучшую стратегию Zapret. Это может занять несколько минут.", "AltFy will check availability and latency, then enable the best Zapret preset. This may take a few minutes.")}</p>}
        {progress && <div className="setup-box" role="status">
          <div className="flex justify-between gap-2"><span className="truncate">{progress.name}</span>{progress.progress}%</div>
          <progress value={progress.progress} max={100}/>
          <button className="setup-skip" disabled={canceling} onClick={() => void cancelScan()}>{canceling ? t("Останавливаем…", "Stopping…") : t("Пропустить подбор", "Skip selection")}</button>
        </div>}
        {error && <div className="setup-error" role="alert">{error}</div>}
        {!progress && (selected ? <>
          <div className="setup-presets" role="group" aria-label={t("Стратегии DPI", "DPI presets")}>
            {choices.map((item, index) => <button key={item.name} aria-pressed={selected === item}
              disabled={applying} onClick={() => { setSelected(item); setError(""); }}>
              <span className="setup-mark">{selected === item && <Check size={14}/>}</span>
              <span className="min-w-0">
                <strong className="block truncate" title={item.name}>{item.name}</strong>
                <small>{t("Сервисы", "Services")} {item.services}/{total} · {item.ping > 0 ? item.ping + t(" мс", " ms") : "—"}</small>
              </span>
              {index === 0 && <small>{t("Рекомендуем", "Recommended")}</small>}
            </button>)}
          </div>
          <button className="setup-primary" disabled={applying} onClick={applySelection}>
            {applying ? t("Применяем…", "Applying…") : t("Применить и продолжить", "Apply and continue")}<ArrowRight size={17}/>
          </button>
          {error && <button className="setup-skip" onClick={() => setStep(2)}>{t("Пропустить шаг", "Skip step")}</button>}
        </> :
          <>
            <button className="setup-primary" onClick={scan}>{error ? t("Повторить", "Retry") : t("Подобрать и включить", "Find and enable")}</button>
            <button className="setup-skip" onClick={() => setStep(2)}>{t("Пропустить шаг", "Skip step")}</button>
          </>)}
      </>}
      {step === 2 && <>
        <h1>{t("Telegram через TG-WS", "Telegram via TG-WS")}</h1>
        <p>{t("Нажмите «Добавить в Telegram» и подтвердите подключение в Telegram Desktop. Для работы прокси оставьте AltFy в трее.", "Click Add to Telegram and confirm in Telegram Desktop. Keep AltFy in the tray to use the proxy.")}</p>
        <TgProxyPage setup enabled={tgEnabled} pending={tgPending} onEnabledChange={onTg} onPortChange={onPort}/>
        <button className="setup-skip" disabled={tgPending} onClick={onFinish}>{tgEnabled ? t("Готово", "Done") : t("Пропустить шаг", "Skip step")}</button>
      </>}
    </div>
  </section>;
}
