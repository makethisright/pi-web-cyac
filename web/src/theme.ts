import { useSyncExternalStore } from "react";
import type { ThemeDescriptor } from "../../shared/protocol";

export type Theme = "dark" | "light";
export type Brand = string;

interface InjectedThemes {
  themes: ThemeDescriptor[];
  defaultTheme: string;
}

declare global {
  interface Window {
    __PI_WEB_THEMES__?: InjectedThemes;
  }
}

const FALLBACK_CY: ThemeDescriptor = {
  id: "cy",
  name: "Cradle",
  wordmark: "Cradle",
  claim: "Escape will page on-call",
  darkLabel: "Dark",
  lightLabel: "Light",
  markSvg:
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">' +
    '<path fill="#ff2e93" d="M4,24 H32 L44,44 H76 L88,24 H116 L90,68 H30 Z M44,76 H76 L96,104 H24 Z"/>' +
    '<path fill="#94004b" d="M88,24 H116 L90,68 H74 L86,44 H76 Z M66,76 H76 L96,104 H80 Z"/>' +
    "</svg>",
};

export const THEMES: { value: Theme; hint: string }[] = [
  { value: "dark", hint: "Dark ground" },
  { value: "light", hint: "Light ground" },
];

const THEME_KEY = "pi-web-theme";
const BRAND_KEY = "pi-web-brand";
const themeListeners = new Set<() => void>();
const brandListeners = new Set<() => void>();
const listListeners = new Set<() => void>();

let brands: ThemeDescriptor[] = window.__PI_WEB_THEMES__?.themes?.length
  ? window.__PI_WEB_THEMES__.themes
  : [FALLBACK_CY];
let defaultBrand: string = window.__PI_WEB_THEMES__?.defaultTheme || brands[0]!.id;

function readTheme(): Theme {
  return document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
}

function readBrand(): Brand {
  const cur = document.documentElement.getAttribute("data-brand");
  if (cur && brands.some((b) => b.id === cur)) return cur;
  return defaultBrand;
}

export function setTheme(next: Theme) {
  document.documentElement.setAttribute("data-theme", next);
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch {
    // Theme still applies for this page view.
  }
  themeListeners.forEach((l) => l());
}

export function setBrand(next: Brand) {
  if (!brands.some((b) => b.id === next)) return;
  document.documentElement.setAttribute("data-brand", next);
  try {
    localStorage.setItem(BRAND_KEY, next);
  } catch {
    // Brand still applies for this page view.
  }
  brandListeners.forEach((l) => l());
}

export function useTheme(): Theme {
  return useSyncExternalStore(
    (l) => {
      themeListeners.add(l);
      return () => themeListeners.delete(l);
    },
    readTheme,
  );
}

export function useBrand(): Brand {
  return useSyncExternalStore(
    (l) => {
      brandListeners.add(l);
      return () => brandListeners.delete(l);
    },
    readBrand,
  );
}

export function useBrands(): ThemeDescriptor[] {
  return useSyncExternalStore(
    (l) => {
      listListeners.add(l);
      return () => listListeners.delete(l);
    },
    () => brands,
  );
}

export function useBrandInfo(): ThemeDescriptor {
  const list = useBrands();
  const id = useBrand();
  return list.find((b) => b.id === id) ?? list[0] ?? FALLBACK_CY;
}

// In Vite dev mode (npm run dev), index.html is served by Vite without server injection;
// fetch /api/themes once and attach the discovered theme stylesheets.
if (!window.__PI_WEB_THEMES__) {
  void fetch("/api/themes")
    .then((r) => (r.ok ? (r.json() as Promise<InjectedThemes>) : null))
    .then((data) => {
      if (!data?.themes?.length) return;
      for (const t of data.themes) {
        if (!t.stylesheetUrl) continue;
        if (document.querySelector(`link[data-cy-theme="${t.id}"]`)) continue;
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = t.stylesheetUrl;
        link.dataset.cyTheme = t.id;
        document.head.appendChild(link);
      }
      brands = data.themes;
      defaultBrand = data.defaultTheme || brands[0]!.id;
      let saved: string | null = null;
      try {
        saved = localStorage.getItem(BRAND_KEY);
      } catch {
        // Ignore storage errors.
      }
      const next = saved && brands.some((b) => b.id === saved) ? saved : defaultBrand;
      document.documentElement.setAttribute("data-brand", next);
      listListeners.forEach((l) => l());
      brandListeners.forEach((l) => l());
    })
    .catch(() => {});
}
