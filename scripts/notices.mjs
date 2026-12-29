import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync, statSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";

const { packages } = JSON.parse(execFileSync("cargo", [
  "metadata", "--locked", "--offline", "--format-version", "1",
  "--manifest-path", "src-tauri/Cargo.toml", "--filter-platform", "x86_64-pc-windows-msvc",
], { maxBuffer: 32e6 }));
const inventory = [];
const notices = new Map();
const missing = [];
function add(kind, id, license, dir, file) {
  const title = kind + " " + id + " — " + (license || file || "unknown");
  inventory.push(title);
  const names = readdirSync(dir).filter(name => /^(licen[cs]e|copying|notice|ofl|unlicense|copyright)/i.test(name));
  if (file) names.push(file);
  // Some crates publish their license at the workspace root only.
  const sibling = (prefix, name) => join(dirname(packages.find(p => p.name === prefix).manifest_path), name);
  if (!names.length && id.startsWith("webview2-com")) names.push(join(process.cwd(), "scripts/webview2-LICENSE.txt"));
  if (!names.length && id.startsWith("alloc-stdlib@")) names.push(sibling("alloc-no-stdlib", "LICENSE"));
  if (!names.length && id.startsWith("selectors@")) names.push(sibling("cssparser", "LICENSE"));
  if (!names.length && id.startsWith("tauri-plugin@")) names.push(sibling("tauri", "LICENSE-MIT"));
  let count = 0;
  for (const name of names) {
    const path = isAbsolute(name) ? name : join(dir, name);
    if (!statSync(path).isFile()) continue;
    const body = readFileSync(path, "utf8").replace(/\r/g, "").replace(/[ \t]+$/gm, "").trim();
    if (!body) continue;
    if (!notices.has(body)) notices.set(body, new Set());
    notices.get(body).add(title);
    count++;
  }
  if (!count) missing.push(title);
}
for (const p of packages) {
  if (p.source) add("Cargo", p.name + "@" + p.version, p.license, dirname(p.manifest_path), p.license_file);
}
const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
for (const [dir, p] of Object.entries(lock.packages)) {
  if (!dir || p.dev) continue;
  add("npm", dir.split("node_modules/").pop() + "@" + p.version, p.license, dir);
}
const sections = ["Windows x64 dependencies (including Rust build dependencies) · Зависимости Windows x64, включая сборочные пакеты Rust · Windows x64 依赖项（含 Rust 构建依赖）", ...inventory.sort(),
  "\nFlags · Флаги · 旗帜", readFileSync("public/flags/LICENSE.txt", "utf8").replace(/\r/g, "").trim()];
for (const [body, titles] of notices) sections.push("\n" + [...titles].sort().join("\n"), body);
writeFileSync("NOTICES.txt", sections.join("\n").trimEnd() + "\n");
if (missing.length) throw Error("Missing notices: " + missing.join(", "));
console.log(inventory.length + " dependency notices");
