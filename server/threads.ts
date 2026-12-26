import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import {
  type AgentSession,
  createAgentSession,
  createCodemodeExtension,
  createMcpExtension,
  createToolSearchExtension,
  DefaultResourceLoader,
  getAgentDir,
  SettingsManager,
  type ExtensionCommandContextActions,
  ModelRuntime,
  SessionManager,
  type SessionInfo,
} from "@earendil-works/pi-coding-agent";
import type { ModelRef, PiMessage, ServerMsg, Snapshot, ThreadProgress, ThreadSummary } from "../shared/protocol.js";
import { runBuiltin } from "./builtins.js";
import { WEB_BUILTINS } from "./commands.js";
import { config, expandTilde } from "./config.js";
import { type Client, LiveThread, type ThreadOwner, toModelRef } from "./live-thread.js";
import { Sidecar } from "./sidecar.js";

const LIST_TTL_MS = 5_000;
const MAX_WARM_LOADERS = 2;
const REFILL_DELAY_MS = 250;

interface WarmBundle {
  loader: DefaultResourceLoader;
  settingsManager: SettingsManager;
  mcpHost: { thread?: LiveThread };
}

interface WarmEntry {
  promise: Promise<WarmBundle>;
  done: boolean;
}

export interface OpeningInfo {
  id: string;
  cwd: string;
  title: string;
  progress: ThreadProgress;
}

const DEFAULT_PROGRESS: ThreadProgress = {
  phase: "resources",
  label: "Loading extensions & tools",
  step: 2,
  total: 4,
};

function shorten(text: string, max = 60): string {
  const line = text.trim().split("\n")[0]?.trim() ?? "";
  return line.length > max ? `${line.slice(0, max - 3)}...` : line;
}

/**
 * Owns every live pi session (one per thread) and the thread list. The list comes from pi's own
 * session files (SessionManager.listAll) plus live threads that have not been written yet.
 */
export class ThreadManager implements ThreadOwner {
  readonly clients = new Set<Client>();
  private readonly live = new Map<string, LiveThread>();
  private readonly opening = new Map<string, Promise<LiveThread>>();
  private readonly openingCwd = new Map<string, string>();
  private readonly openingProgress = new Map<string, ThreadProgress>();
  private readonly openingWatchers = new Map<string, Set<Client>>();
  private readonly warmLoaders = new Map<string, WarmEntry>();
  private readonly refillTimers = new Set<NodeJS.Timeout>();
  private closed = false;
  private readonly sidecar = new Sidecar(config.stateFile);
  private infos: SessionInfo[] = [];
  private infosAt = 0;
  private infosLoading: Promise<SessionInfo[]> | undefined;
  private broadcastTimer: NodeJS.Timeout | undefined;
  private sweepTimer: NodeJS.Timeout | undefined;

  private constructor(readonly models: ModelRuntime) {}

  static async create(): Promise<ThreadManager> {
    const models = await ModelRuntime.create();
    const manager = new ThreadManager(models);
    manager.sweepTimer = setInterval(() => manager.sweep(), 60_000);
    manager.sweepTimer.unref();
    // Pre-warm a resource loader for the default working directory in the background
    // so opening the first new thread avoids waiting on extension initialization.
    manager.prewarm(config.defaultCwd);
    return manager;
  }

  async availableModels(): Promise<ModelRef[]> {
    try {
      const available = await this.models.getAvailable();
      const list = available.length ? available : this.models.getAvailableSnapshot();
      return list.map((m) => toModelRef(m)).filter((m): m is ModelRef => m !== null);
    } catch (err) {
      console.error("[pi-web] could not list models:", err);
      return [];
    }
  }

  modelsChanged(): void {
    void this.availableModels().then((models) => this.broadcastAll({ type: "models", models }));
  }

  // ---------- thread list ----------

  private async loadInfos(force = false): Promise<SessionInfo[]> {
    if (!force && Date.now() - this.infosAt < LIST_TTL_MS) return this.infos;
    this.infosLoading ??= (config.sessionDir ? SessionManager.listAll(config.sessionDir) : SessionManager.listAll())
      .then((infos) => {
        this.infos = infos;
        this.infosAt = Date.now();
        return infos;
      })
      .finally(() => {
        this.infosLoading = undefined;
      });
    return this.infosLoading;
  }

  async list(force = false): Promise<ThreadSummary[]> {
    const infos = await this.loadInfos(force);
    const byId = new Map<string, ThreadSummary>();
    for (const info of infos) byId.set(info.id, this.fromInfo(info));
    for (const thread of this.live.values()) byId.set(thread.id, this.summaryFor(thread));
    return [...byId.values()].sort((a, b) => b.modified.localeCompare(a.modified));
  }

  private fromInfo(info: SessionInfo): ThreadSummary {
    const live = this.live.get(info.id);
    return {
      id: info.id,
      path: info.path,
      cwd: info.cwd,
      name: info.name,
      title: info.name || shorten(info.firstMessage) || "New thread",
      firstMessage: shorten(info.firstMessage, 140),
      created: info.created.toISOString(),
      modified: info.modified.toISOString(),
      messageCount: info.messageCount,
      live: !!live,
      busy: live?.busy ?? false,
      needsInput: live?.needsInput ?? false,
      archived: !!this.sidecar.get(info.id).archived,
    };
  }

  summaryFor(thread: LiveThread): ThreadSummary {
    const s = thread.session;
    const info = this.infos.find((i) => i.id === thread.id);
    const messages = s.messages as unknown as Array<{ role: string; content?: unknown }>;
    const firstUser = messages.find((m) => m.role === "user");
    const firstText =
      typeof firstUser?.content === "string"
        ? firstUser.content
        : Array.isArray(firstUser?.content)
          ? firstUser.content.map((b: any) => (b?.type === "text" ? b.text : "")).join("")
          : (info?.firstMessage ?? "");
    const now = new Date().toISOString();
    return {
      id: thread.id,
      path: s.sessionFile,
      cwd: s.sessionManager.getCwd(),
      name: s.sessionName,
      title: s.sessionName || shorten(firstText) || "New thread",
      firstMessage: shorten(firstText, 140),
      created: info?.created.toISOString() ?? now,
      modified: thread.busy ? now : new Date(Math.max(info?.modified.getTime() ?? 0, thread.lastActivity)).toISOString(),
      messageCount: messages.length,
      live: true,
      busy: thread.busy,
      needsInput: thread.needsInput,
      archived: !!this.sidecar.get(thread.id).archived,
    };
  }

  /** Coalesces list pushes so a burst of state changes sends one update. */
  threadsChanged(): void {
    if (this.broadcastTimer) return;
    this.broadcastTimer = setTimeout(async () => {
      this.broadcastTimer = undefined;
      const threads = await this.list(true).catch(() => undefined);
      if (threads) this.broadcastAll({ type: "threads", threads });
    }, 150);
  }

  broadcastAll(msg: ServerMsg): void {
    for (const client of this.clients) client.send(msg);
  }

  setArchived(id: string, archived: boolean): void {
    this.sidecar.set(id, { archived });
    this.threadsChanged();
  }

  setArchivedMany(ids: string[], archived: boolean): void {
    if (!ids.length) return;
    this.sidecar.setMany(ids, { archived });
    this.threadsChanged();
  }

  // ---------- opening and creating ----------

  isLive(id: string): boolean {
    return this.live.has(id);
  }

  /** Instant cwd lookup covering live threads, threads currently booting, and persisted sessions. */
  async cwdFor(id: string): Promise<string | undefined> {
    const live = this.live.get(id);
    if (live) return live.session.sessionManager.getCwd();
    const pending = this.openingCwd.get(id);
    if (pending) return pending;
    const infos = await this.loadInfos();
    const found = infos.find((i) => i.id === id) ?? (await this.loadInfos(true)).find((i) => i.id === id);
    return found?.cwd;
  }

  getOpeningInfo(id: string): OpeningInfo | undefined {
    const cwd = this.openingCwd.get(id);
    if (!cwd) return undefined;
    const info = this.infos.find((i) => i.id === id);
    return {
      id,
      cwd,
      title: info ? this.fromInfo(info).title : "New thread",
      progress: this.openingProgress.get(id) ?? DEFAULT_PROGRESS,
    };
  }

  watchOpening(id: string, client: Client): void {
    let set = this.openingWatchers.get(id);
    if (!set) {
      set = new Set();
      this.openingWatchers.set(id, set);
    }
    set.add(client);
  }

  unwatchOpening(id: string, client: Client): void {
    const set = this.openingWatchers.get(id);
    if (!set) return;
    set.delete(client);
    if (set.size === 0) this.openingWatchers.delete(id);
  }

  private emitProgress(id: string, progress: ThreadProgress): void {
    this.openingProgress.set(id, progress);
    const watchers = this.openingWatchers.get(id);
    if (!watchers || watchers.size === 0) return;
    const cwd = this.openingCwd.get(id);
    const info = this.infos.find((i) => i.id === id);
    const msg: ServerMsg = {
      type: "thread_progress",
      threadId: id,
      cwd,
      title: info ? this.fromInfo(info).title : "New thread",
      progress,
    };
    for (const client of watchers) client.send(msg);
  }

  invalidateWarm(): void {
    this.warmLoaders.clear();
  }

  private buildBundle(cwd: string): Promise<WarmBundle> {
    const agentDir = getAgentDir();
    const settingsManager = SettingsManager.create(cwd, agentDir);
    const mcpHost: { thread?: LiveThread } = {};
    // SDK sessions skip pi's built-in extensions; load the same ones the pi CLI does. MCP sign-in
    // links go to the thread as a notice, since the server's own browser may be on another machine.
    const loader = new DefaultResourceLoader({
      cwd,
      agentDir,
      settingsManager,
      extensionFactories: [
        { name: "codemode", factory: createCodemodeExtension(), replaceable: true, builtin: true },
        { name: "tool-search", factory: createToolSearchExtension(), replaceable: true, builtin: true },
        {
          name: "mcp",
          factory: createMcpExtension({
            openUrl: (url) => mcpHost.thread?.notify(`MCP sign-in: [open the authorization page](${url})`, "info"),
          }),
          replaceable: true,
          builtin: true,
        },
      ] as never,
    });
    return loader.reload().then(() => ({ loader, settingsManager, mcpHost }));
  }

  private prewarm(cwd: string): void {
    if (this.closed) return;
    let dir: string;
    try {
      dir = resolve(expandTilde(cwd));
      assertDir(dir);
    } catch {
      return;
    }
    if (this.warmLoaders.has(dir)) return;
    while (this.warmLoaders.size >= MAX_WARM_LOADERS) {
      const oldest = this.warmLoaders.keys().next().value;
      if (!oldest) break;
      this.warmLoaders.delete(oldest);
    }
    const entry: WarmEntry = {
      done: false,
      promise: this.buildBundle(dir),
    };
    entry.promise.then(
      () => {
        entry.done = true;
      },
      () => {
        if (this.warmLoaders.get(dir) === entry) this.warmLoaders.delete(dir);
      },
    );
    this.warmLoaders.set(dir, entry);
  }

  private schedulePrewarm(cwd: string): void {
    if (this.closed) return;
    const timer = setTimeout(() => {
      this.refillTimers.delete(timer);
      this.prewarm(cwd);
    }, REFILL_DELAY_MS);
    timer.unref();
    this.refillTimers.add(timer);
  }

  private hasReadyWarm(cwd: string): boolean {
    return !!this.warmLoaders.get(resolve(expandTilde(cwd)))?.done;
  }

  private takeWarm(cwd: string): WarmEntry | undefined {
    const entry = this.warmLoaders.get(cwd);
    if (!entry) return undefined;
    this.warmLoaders.delete(cwd);
    return entry;
  }

  /** Fast read-only snapshot from the session JSONL on disk (~2ms), before extensions finish loading. */
  async previewSnapshot(id: string): Promise<Snapshot | null> {
    if (this.live.has(id)) return null;
    let info = (await this.loadInfos()).find((i) => i.id === id);
    info ??= (await this.loadInfos(true)).find((i) => i.id === id);
    if (!info) return null;
    const sm = SessionManager.open(info.path, config.sessionDir);
    const ctx = sm.buildSessionContext();
    const messages = JSON.parse(JSON.stringify(ctx.messages ?? [])) as PiMessage[];
    let tokens = 0;
    let cost = 0;
    for (const m of messages) {
      if (m.role !== "assistant" || !m.usage) continue;
      tokens += m.usage.totalTokens ?? 0;
      cost += m.usage.cost?.total ?? 0;
    }
    const model = ctx.model
      ? (toModelRef(this.models.getModel(ctx.model.provider, ctx.model.modelId)) ?? {
          provider: ctx.model.provider,
          id: ctx.model.modelId,
        })
      : null;
    const summary = this.fromInfo(info);
    return {
      thread: summary,
      messages,
      streamingIndex: null,
      tools: [],
      state: {
        busy: false,
        model,
        thinkingLevel: ctx.thinkingLevel || "off",
        thinkingLevels: [],
        stats: { tokens, cost, contextPercent: null, contextWindow: model?.contextWindow ?? null },
        queue: { steering: [], followUp: [] },
        title: summary.title,
      },
      pendingUi: [],
      notices: [],
      statuses: {},
      widgets: {},
      commands: WEB_BUILTINS,
      loading: this.openingProgress.get(id) ?? DEFAULT_PROGRESS,
    };
  }

  async get(id: string): Promise<LiveThread> {
    const live = this.live.get(id);
    if (live) return live;
    const pending = this.opening.get(id);
    if (pending) return pending;
    const promise = (async () => {
      let info = (await this.loadInfos()).find((i) => i.id === id);
      info ??= (await this.loadInfos(true)).find((i) => i.id === id);
      if (!info) throw new Error(`Unknown thread ${id}`);
      return this.openPath(info.path, info.id);
    })().finally(() => this.opening.delete(id));
    this.opening.set(id, promise);
    return promise;
  }

  /**
   * Starts creating a new thread, firing onCreated as soon as the session ID is allocated (~1ms)
   * so callers can focus the thread immediately while extensions finish loading.
   */
  startCreate(
    cwd: string = config.defaultCwd,
    onCreated?: (info: { id: string; cwd: string; warmReady: boolean }) => void,
  ): Promise<LiveThread> {
    // "~"/"~/…" from the new-thread form (or the API) resolve to the home directory.
    const dir = resolve(expandTilde(cwd));
    assertDir(dir);
    const sm = SessionManager.create(dir, config.sessionDir);
    const id = sm.getSessionId();
    const warmReady = this.hasReadyWarm(dir);
    this.openingCwd.set(id, dir);
    if (!warmReady) {
      this.openingProgress.set(id, { phase: "settings", label: "Preparing session", step: 1, total: 4 });
    }
    const promise = this.adopt(sm).finally(() => {
      this.opening.delete(id);
      this.openingCwd.delete(id);
      this.openingProgress.delete(id);
      this.openingWatchers.delete(id);
    });
    this.opening.set(id, promise);
    onCreated?.({ id, cwd: dir, warmReady });
    return promise;
  }

  async create(cwd: string = config.defaultCwd): Promise<LiveThread> {
    return this.startCreate(cwd);
  }

  async openPath(path: string, knownId?: string): Promise<LiveThread> {
    const existing = [...this.live.values()].find((t) => t.session.sessionFile === path);
    if (existing) return existing;
    const sm = SessionManager.open(path, config.sessionDir);
    const cwd = sm.getCwd();
    assertDir(cwd);
    const id = knownId ?? sm.getSessionId();
    this.openingCwd.set(id, cwd);
    try {
      return await this.adopt(sm);
    } finally {
      this.openingCwd.delete(id);
      this.openingProgress.delete(id);
      this.openingWatchers.delete(id);
    }
  }

  private async adopt(sessionManager: SessionManager, setup?: (session: AgentSession) => Promise<void>): Promise<LiveThread> {
    const cwd = sessionManager.getCwd();
    const id = sessionManager.getSessionId();
    this.openingCwd.set(id, cwd);
    const savedModel = sessionManager.buildSessionContext().model;
    const warm = this.takeWarm(cwd);
    const wasWarmReady = !!warm?.done;
    let bundle: WarmBundle | undefined;

    if (warm) {
      if (!wasWarmReady) {
        this.emitProgress(id, { phase: "resources", label: "Loading extensions & tools", step: 2, total: 4 });
      }
      try {
        bundle = await warm.promise;
        // Refresh settings so changes made after pre-warming (e.g. defaultModel) apply.
        await bundle.settingsManager.reload();
      } catch {
        bundle = undefined;
      }
    }

    if (!bundle) {
      this.emitProgress(id, { phase: "resources", label: "Loading extensions & tools", step: 2, total: 4 });
      bundle = await this.buildBundle(cwd);
    }

    if (!wasWarmReady) {
      this.emitProgress(id, { phase: "session", label: "Starting agent session", step: 3, total: 4 });
    }
    const { session, modelFallbackMessage } = await createAgentSession({
      cwd,
      sessionManager,
      settingsManager: bundle.settingsManager,
      resourceLoader: bundle.loader,
      modelRuntime: this.models,
    });
    const thread = new LiveThread(session, this);
    bundle.mcpHost.thread = thread;
    this.live.set(thread.id, thread);
    if (!wasWarmReady) {
      this.emitProgress(id, { phase: "binding", label: "Connecting extensions & models", step: 4, total: 4 });
    }
    await thread.start();
    // Extension-registered providers (e.g. pi-endpoints) are applied during bindExtensions() in
    // thread.start(), after createAgentSession() already tried to resolve the model. Re-resolve now.
    let fallbackMsg = modelFallbackMessage;
    const savedMatch = savedModel ? this.models.getModel(savedModel.provider, savedModel.modelId) : undefined;
    if (savedMatch && (!session.model || fallbackMsg)) {
      await session.setModel(savedMatch);
      fallbackMsg = undefined;
    } else if (!session.model) {
      const defProvider = bundle.settingsManager.getDefaultProvider();
      const defModel = bundle.settingsManager.getDefaultModel();
      const recovered =
        (defProvider && defModel && this.models.getModel(defProvider, defModel)) ||
        this.models.getAvailableSnapshot()[0];
      if (recovered) {
        await session.setModel(recovered);
        fallbackMsg = undefined;
      }
    }
    if (setup) await setup(session);
    if (fallbackMsg) thread.notify(fallbackMsg, "warning");
    this.threadsChanged();
    this.modelsChanged();
    // Refill the warm slot in the background after the current response flushes.
    this.schedulePrewarm(cwd);
    return thread;
  }

  runBuiltin(thread: LiveThread, text: string): Promise<boolean> {
    return runBuiltin(this, thread, text);
  }

  /** /new: a fresh thread in the same directory, focused in every browser. */
  async newThread(from: LiveThread): Promise<void> {
    const next = await this.create(from.session.sessionManager.getCwd());
    this.focus(next);
  }

  /** Focus a thread in every browser (used when an extension command opens a new session). */
  private focus(thread: LiveThread): void {
    this.broadcastAll({ type: "focus", threadId: thread.id });
  }

  /**
   * ctx actions for extension commands. pi's runtime replaces "the" active session; a multi-thread
   * server opens the new session as another thread instead and focuses it in the browser.
   */
  commandActions(thread: LiveThread): ExtensionCommandContextActions {
    const session = () => thread.session;
    return {
      waitForIdle: () => session().waitForIdle(),
      newSession: async (options) => {
        const sm = SessionManager.create(session().sessionManager.getCwd(), config.sessionDir);
        if (options?.parentSession) sm.newSession({ parentSession: options.parentSession });
        const next = await this.adopt(sm, async (s) => {
          if (options?.setup) {
            await options.setup(s.sessionManager);
            s.refreshContext();
          }
        });
        if (options?.withSession) await options.withSession(next.session.createReplacedSessionContext());
        this.focus(next);
        return { cancelled: false };
      },
      fork: async (entryId, options) => {
        const position = options?.position ?? "before";
        const current = session();
        const entry = current.sessionManager.getEntry(entryId);
        if (!entry) throw new Error("Invalid entry ID for forking");
        let targetLeafId: string | null;
        let selectedText: string | undefined;
        if (position === "at") {
          targetLeafId = entry.id;
        } else {
          const message = entry.type === "message" ? (entry.message as any) : undefined;
          if (message?.role !== "user") throw new Error("Invalid entry ID for forking");
          targetLeafId = entry.parentId;
          selectedText =
            typeof message.content === "string"
              ? message.content
              : (message.content ?? []).map((b: any) => (b?.type === "text" ? b.text : "")).join("");
        }
        const file = current.sessionFile;
        let sm: SessionManager;
        if (!targetLeafId || !file || !existsSync(file)) {
          sm = SessionManager.create(current.sessionManager.getCwd(), config.sessionDir);
          if (file) sm.newSession({ parentSession: file });
        } else {
          sm = SessionManager.open(file, config.sessionDir);
          if (!sm.createBranchedSession(targetLeafId)) throw new Error("Failed to create forked session");
        }
        const next = await this.adopt(sm);
        if (selectedText) next.setEditorText(selectedText);
        if (options?.withSession) await options.withSession(next.session.createReplacedSessionContext());
        this.focus(next);
        return { cancelled: false };
      },
      navigateTree: async (targetId, options) => {
        const result = await session().navigateTree(targetId, options);
        return { cancelled: result.cancelled };
      },
      switchSession: async (sessionPath, options) => {
        const next = await this.openPath(sessionPath);
        if (options?.withSession) await options.withSession(next.session.createReplacedSessionContext());
        this.focus(next);
        return { cancelled: false };
      },
      reload: async () => {
        await session().reload();
      },
    };
  }

  // ---------- lifecycle ----------

  /** Dispose idle threads nobody is watching; they reopen from disk on the next subscribe. */
  private sweep(): void {
    const cutoff = Date.now() - config.idleMinutes * 60_000;
    for (const [id, thread] of this.live) {
      if (thread.subscribers.size > 0 || thread.busy || thread.needsInput) continue;
      if (thread.lastActivity > cutoff) continue;
      // Never drop a thread that has not been written yet: it would vanish from the list.
      if (!thread.session.sessionFile || !existsSync(thread.session.sessionFile)) continue;
      this.live.delete(id);
      thread.dispose();
    }
  }

  async shutdown(): Promise<void> {
    this.closed = true;
    if (this.sweepTimer) clearInterval(this.sweepTimer);
    for (const timer of this.refillTimers) clearTimeout(timer);
    this.refillTimers.clear();
    this.warmLoaders.clear();
    for (const thread of this.live.values()) {
      try {
        thread.dispose();
      } catch {
        // Best effort on shutdown.
      }
    }
    this.live.clear();
  }
}

function assertDir(path: string): void {
  let ok = false;
  try {
    ok = statSync(path).isDirectory();
  } catch {
    ok = false;
  }
  if (!ok) throw new Error(`Working directory does not exist: ${path}`);
}
