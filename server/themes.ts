import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import type { ThemeDescriptor } from "../shared/protocol.js";

const here = dirname(fileURLToPath(import.meta.url));

const BASE_CY_MARK =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">' +
  '<path fill="#ff2e93" d="M4,24 H32 L44,44 H76 L88,24 H116 L90,68 H30 Z M44,76 H76 L96,104 H24 Z"/>' +
  '<path fill="#94004b" d="M88,24 H116 L90,68 H74 L86,44 H76 Z M66,76 H76 L96,104 H80 Z"/>' +
  "</svg>";

const BASE_CY_LOCKUP =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 614 120" fill="currentColor">' +
  '<path fill="#ff2e93" d="M4,24 H32 L44,44 H76 L88,24 H116 L90,68 H30 Z M44,76 H76 L96,104 H24 Z"/>' +
  '<path fill="#94004b" d="M88,24 H116 L90,68 H74 L86,44 H76 Z M66,76 H76 L96,104 H80 Z"/>' +
  '<path d="M174.7 63Q174.7 55.4 178.1 49.9Q181.5 44.4 187.1 41.4Q192.6 38.4 199.2 38.4Q204.6 38.4 208.9 39.7Q213.1 41.1 216.5 43.5Q219.9 45.9 222.4 48.8V31.3Q217.8 27.6 212.3 25.5Q206.8 23.4 198.4 23.4Q189.7 23.4 182.2 26.3Q174.8 29.2 169.4 34.4Q163.9 39.7 160.9 47Q157.9 54.3 157.9 63Q157.9 71.7 160.9 79Q163.9 86.3 169.4 91.6Q174.8 96.8 182.2 99.7Q189.7 102.6 198.4 102.6Q206.8 102.6 212.3 100.5Q217.8 98.4 222.4 94.7V77.2Q219.9 80.1 216.5 82.5Q213.1 84.8 208.9 86.2Q204.6 87.6 199.2 87.6Q192.6 87.6 187.1 84.6Q181.5 81.6 178.1 76.1Q174.7 70.5 174.7 63Z M263.1 65.6 285.9 101H304.3L279.4 65.6ZM245.8 25V101H261.3V25ZM255.3 38.3H270.4Q274.5 38.3 277.4 39.6Q280.4 40.9 282.1 43.5Q283.7 46 283.7 49.7Q283.7 53.3 282.1 55.8Q280.4 58.4 277.4 59.7Q274.5 61.1 270.4 61.1H255.3V73.4H271.3Q280.3 73.4 286.6 70.4Q293 67.3 296.3 61.9Q299.7 56.4 299.7 49.2Q299.7 41.9 296.3 36.5Q293 31 286.6 28Q280.3 25 271.3 25H255.3Z M331.6 83.8H371.8L369.9 71.5H333.5ZM351.5 49.6 362.9 76.1 362.7 80 372.5 101H390L351.5 20.5L313 101H330.5L340.5 79.3L340.2 75.8Z M406.3 25V101H422.2V25ZM432.1 101Q444.1 101 453.1 96.3Q462.1 91.6 467 83.1Q472 74.6 472 63Q472 51.4 467 42.9Q462.1 34.4 453.1 29.7Q444.1 25 432.1 25H416.3V39.1H431.7Q436.7 39.1 441.1 40.5Q445.5 41.9 448.9 44.8Q452.2 47.6 454.1 52.2Q456 56.7 456 63Q456 69.3 454.1 73.8Q452.2 78.4 448.9 81.2Q445.5 84.1 441.1 85.5Q436.7 86.9 431.7 86.9H416.3V101Z M492 25V101H537.9V87.4H507.5V25Z M564.7 101H603.1V87.9H564.7ZM564.7 38.1H603.1V25H564.7ZM564.7 67.1H600.9V54.2H564.7ZM554.8 25V101H569.8V25Z"/>' +
  "</svg>";

/** Tag monochrome mark paths inside a lockup.svg so CSS can tint the mark in the brand colour. */
function tagMarkPaths(lockupSvg: string | undefined, markSvg: string | undefined): string | undefined {
  if (!lockupSvg || !markSvg) return lockupSvg;
  const markDs = new Set([...markSvg.matchAll(/<path\b[^>]*\bd="([^"]+)"/g)].map((m) => m[1]));
  if (!markDs.size) return lockupSvg;
  return lockupSvg.replace(/<path\b([^>]*\bd="([^"]+)"[^>]*)>/g, (full, attrs: string, d: string) =>
    markDs.has(d) && !/\b(class|fill)=/.test(attrs) ? `<path class="brand-mark"${attrs}>` : full,
  );
}

export const BASE_CY_THEME: ThemeDescriptor = {
  id: "cy",
  name: "Cradle",
  wordmark: "Cradle",
  claim: "Escape will page on-call",
  darkLabel: "Dark",
  lightLabel: "Light",
  markSvg: BASE_CY_MARK,
  lockupSvg: tagMarkPaths(BASE_CY_LOCKUP, BASE_CY_MARK),
};

export interface DiscoveredTheme {
  descriptor: ThemeDescriptor;
  dir: string;
  stylesheet: string;
}

export interface ThemeRegistry {
  themes: ThemeDescriptor[];
  defaultTheme: string;
  byId: Map<string, DiscoveredTheme>;
}

const MIME: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

function readJson(path: string): Record<string, unknown> | null {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** Scope a theme's tokens.css rules under [data-brand="<id>"] so multiple themes can coexist. */
export function scopeThemeTokens(brand: string, tokensCss: string): string {
  return tokensCss
    .replace(
      /:root,\s*\[data-theme="dark"\]\s*\{/g,
      `[data-brand="${brand}"], [data-brand="${brand}"][data-theme="dark"], [data-brand="${brand}"] [data-theme="dark"]:not([data-brand]) {`,
    )
    .replace(/:root\s*\{/g, `[data-brand="${brand}"] {`)
    .replace(
      /\[data-theme="light"\]\s*\{/g,
      `[data-brand="${brand}"][data-theme="light"], [data-brand="${brand}"] [data-theme="light"]:not([data-brand]) {`,
    );
}

function loadThemeDir(dir: string): DiscoveredTheme | null {
  const pkgPath = join(dir, "package.json");
  if (!existsSync(pkgPath)) return null;
  const pkg = readJson(pkgPath);
  const meta = pkg?.theme as Record<string, unknown> | undefined;
  if (!meta || typeof meta.id !== "string" || typeof meta.wordmark !== "string") return null;
  const id = meta.id.trim().toLowerCase();
  if (!/^[a-z0-9-]+$/.test(id) || id === "cy") return null;

  const tokensCssPath = join(dir, "tokens.css");
  const themeCssPath = join(dir, "theme.css");
  if (!existsSync(tokensCssPath) && !existsSync(themeCssPath)) return null;

  const tokensCss = existsSync(tokensCssPath) ? readFileSync(tokensCssPath, "utf8") : "";
  const scoped = tokensCss ? scopeThemeTokens(id, tokensCss) : "";
  let stylesheet: string;
  if (existsSync(themeCssPath)) {
    const raw = readFileSync(themeCssPath, "utf8");
    const replaced = raw.replace(/@import\s+url\(["']\.\/tokens\.css["']\);/, scoped);
    stylesheet = replaced === raw && scoped ? `${scoped}\n${raw}` : replaced;
  } else {
    stylesheet = scoped;
  }

  // Pull display name and dark/light mode labels from tokens.json when available.
  const tokensJson = readJson(join(dir, "tokens.json"));
  const name =
    (typeof meta.name === "string" && meta.name.trim()) ||
    (typeof tokensJson?.name === "string" && tokensJson.name.trim()) ||
    meta.wordmark;

  let darkLabel = "Dark";
  let lightLabel = "Light";
  const colorThemes = (tokensJson?.color as { themes?: { id?: string; name?: string }[] } | undefined)?.themes;
  if (Array.isArray(colorThemes)) {
    for (const ct of colorThemes) {
      if (ct.id === "dark" && typeof ct.name === "string" && ct.name.trim()) darkLabel = ct.name.trim();
      if (ct.id === "light" && typeof ct.name === "string" && ct.name.trim()) lightLabel = ct.name.trim();
    }
  }

  const readSvg = (rel: unknown): string | undefined => {
    if (typeof rel !== "string" || !rel) return undefined;
    const p = safeResolve(dir, rel);
    if (!p || !existsSync(p)) return undefined;
    try {
      return readFileSync(p, "utf8").trim();
    } catch {
      return undefined;
    }
  };
  const markSvg = readSvg(meta.mark);
  const lockupSvg = tagMarkPaths(readSvg(meta.lockup), markSvg);

  return {
    dir: realpathSync(dir),
    stylesheet,
    descriptor: {
      id,
      name,
      wordmark: meta.wordmark,
      claim: typeof meta.claim === "string" && meta.claim.trim() ? meta.claim.trim() : undefined,
      darkLabel,
      lightLabel,
      markSvg,
      lockupSvg,
      stylesheetUrl: `/themes/${encodeURIComponent(id)}/theme.css`,
    },
  };
}

function listDirs(parent: string): string[] {
  if (!existsSync(parent)) return [];
  try {
    return readdirSync(parent, { withFileTypes: true })
      .filter((e) => e.isDirectory() || e.isSymbolicLink())
      .map((e) => join(parent, e.name));
  } catch {
    return [];
  }
}

/** Collect candidate theme package directories from a node_modules folder, a repo, or a direct theme folder. */
function collectFromRoot(root: string, out: string[]) {
  if (!existsSync(root)) return;
  // Direct theme package (e.g. PI_WEB_THEME_DIRS=/path/to/cy-theme-cyberacme)
  if (existsSync(join(root, "package.json"))) {
    out.push(root);
    // Workspace monorepo (e.g. cy-design-system/packages/*)
    for (const sub of listDirs(join(root, "packages"))) out.push(sub);
    return;
  }
  // Directory of packages (e.g. node_modules/ or a folder containing theme packages)
  for (const entry of listDirs(root)) {
    const base = entry.split(sep).pop() ?? "";
    if (base.startsWith("@")) {
      for (const scoped of listDirs(entry)) {
        out.push(scoped);
        for (const sub of listDirs(join(scoped, "packages"))) out.push(sub);
      }
    } else {
      out.push(entry);
      for (const sub of listDirs(join(entry, "packages"))) out.push(sub);
    }
  }
}

function ancestorNodeModules(start: string): string[] {
  const dirs: string[] = [];
  let cur = resolve(start);
  while (true) {
    const nm = join(cur, "node_modules");
    if (existsSync(nm)) dirs.push(nm);
    const parent = dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return dirs;
}

/** Discover installed cy theme packages at runtime. */
export function discoverThemes(options: { extraDirs?: string[]; preferredDefault?: string } = {}): ThemeRegistry {
  const roots: string[] = [];
  if (options.extraDirs?.length) roots.push(...options.extraDirs);

  // pi's own installed packages (~/.pi/agent/npm/node_modules and ~/.pi/agent/git/*/*/*)
  const agentDir = getAgentDir();
  roots.push(join(agentDir, "npm", "node_modules"));
  const gitDir = join(agentDir, "git");
  for (const host of listDirs(gitDir)) {
    for (const org of listDirs(host)) {
      for (const repo of listDirs(org)) roots.push(repo);
    }
  }

  // Ancestor node_modules from this package and from cwd.
  roots.push(...ancestorNodeModules(here));
  roots.push(...ancestorNodeModules(process.cwd()));

  const candidates: string[] = [];
  const seenRoots = new Set<string>();
  for (const r of roots) {
    let real: string;
    try {
      real = realpathSync(r);
    } catch {
      continue;
    }
    if (seenRoots.has(real)) continue;
    seenRoots.add(real);
    collectFromRoot(real, candidates);
  }

  const byId = new Map<string, DiscoveredTheme>();
  const discovered: ThemeDescriptor[] = [];
  for (const dir of candidates) {
    const theme = loadThemeDir(dir);
    if (!theme || byId.has(theme.descriptor.id)) continue;
    byId.set(theme.descriptor.id, theme);
    discovered.push(theme.descriptor);
  }
  discovered.sort((a, b) => a.name.localeCompare(b.name));

  // Built-in base cy theme is always available.
  const themes = [...discovered, BASE_CY_THEME];

  const preferred = options.preferredDefault?.trim().toLowerCase();
  const defaultTheme =
    (preferred && themes.some((t) => t.id === preferred) && preferred) ||
    (byId.has("cyberacme") ? "cyberacme" : themes[0]!.id);

  return { themes, defaultTheme, byId };
}

/** Resolve a relative asset path inside a theme directory, rejecting directory traversal. */
export function safeResolve(rootDir: string, relPath: string): string | null {
  const clean = relPath.replace(/^\/+/, "");
  if (!clean || clean.includes("\0")) return null;
  const full = resolve(rootDir, clean);
  const rootPrefix = rootDir.endsWith(sep) ? rootDir : `${rootDir}${sep}`;
  if (!full.startsWith(rootPrefix)) return null;
  return full;
}

export function mimeType(filePath: string): string {
  return MIME[extname(filePath).toLowerCase()] ?? "application/octet-stream";
}
