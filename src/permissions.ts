import { invoke } from "@tauri-apps/api/core";

type Translate = (ru: string, en: string) => string;
let requesting = false;

// Only call from a user action. The current process cannot continue after restart.
export async function requestAdmin(feature: "Zapret" | "TUN", t: Translate) {
  if (requesting) return false;
  requesting = true;
  try {
    if (await invoke<boolean>("is_elevated")) return true;
    const message = t(
      "Для " + feature + " нужны права администратора. Перезапустить AltFy? Соединения прервутся. После запуска повторите действие.",
      feature + " requires administrator access. Restart AltFy? Connections will stop. Repeat the action after restart."
    );
    if (window.confirm(message)) await invoke("restart_elevated");
    return false;
  } finally {
    requesting = false;
  }
}
