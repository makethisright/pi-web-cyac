import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import type { ThemeDescriptor } from "../shared/protocol.js";

const here = dirname(fileURLToPath(import.meta.url));

const BASE_CY_MARK =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" fill="currentColor">' +
  '<path d="M0,0H102L74,28H28V74L0,102Z"/>' +
  '<path d="M120,120H18L46,92H92V46L120,18Z"/>' +
  '<path d="M46,46H74V74H46Z"/>' +
  "</svg>";

const BASE_CY_LOCKUP =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 406 120" fill="currentColor">' +
  '<path d="M0,0H102L74,28H28V74L0,102Z"/>' +
  '<path d="M120,120H18L46,92H92V46L120,18Z"/>' +
  '<path d="M46,46H74V74H46Z"/>' +
  '<path d="M222.4 108.3Q203.5 108.3 190.7 102.8Q177.9 97.3 171.5 86.5Q165.1 75.7 165.1 59.9Q165.1 36.8 179.8 24.2Q194.5 11.6 222.2 11.6Q238 11.6 250 16.1Q262.1 20.6 268.8 29Q275.5 37.5 275.5 49.4H255.3Q255.3 42.6 251.1 38.1Q246.8 33.5 239.4 31.2Q231.9 28.9 221.8 28.9Q210.9 28.9 203 32.4Q195 35.8 190.7 42.4Q186.3 48.9 186.3 58.1V61.5Q186.3 70.9 190.7 77.5Q195 84.1 203.1 87.6Q211.1 91.1 222 91.1Q232.4 91.1 240 88.8Q247.5 86.6 251.7 82Q255.8 77.5 255.8 70.8H275.7Q275.7 82.5 269 90.9Q262.4 99.4 250.4 103.8Q238.4 108.3 222.4 108.3Z M338.2 106.7V68.9L292.5 13.3H317.4L348.4 52.3H349.8L381.2 13.3H404.7L358.9 68.9V106.7Z"/>' +
  "</svg>";

/** Tag mark paths inside a monochrome lockup.svg so CSS can tint the mark in the brand colour. */
function tagMarkPaths(lockupSvg: string | undefined, markSvg: string | undefined): string | undefined {
  if (!lockupSvg || !markSvg) return lockupSvg;
  const markDs = new Set([...markSvg.matchAll(/<path\b[^>]*\bd="([^"]+)"/g)].map((m) => m[1]));
  if (!markDs.size) return lockupSvg;
  return lockupSvg.replace(/<path\b([^>]*\bd="([^"]+)"[^>]*)>/g, (full, attrs: string, d: string) =>
    markDs.has(d) && !/\bclass=/.test(attrs) ? `<path class="brand-mark"${attrs}>` : full,
  );
}

export const BASE_CY_THEME: ThemeDescriptor = {
  id: "cy",
  name: "cy",
  wordmark: "cy",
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
