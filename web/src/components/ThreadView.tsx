import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ThreadProgress, ThreadSummary, Widget } from "../../../shared/protocol";
import { Button, Composer, GridLoader, Menu, Metric, Panel, StatusBar, Stepper } from "../cyac";
import { send } from "../socket";
import { type ThreadView as View, toggleTerminal, useStore } from "../store";
import { tildify, tokens } from "./format";
import { usePalette } from "./Palette";
import { TerminalPanel } from "./TerminalPanel";
import { Transcript } from "./Transcript";

const LOAD_STEPS = [
  { id: "settings", code: "01", label: "Settings" },
  { id: "resources", code: "02", label: "Extensions" },
  { id: "session", code: "03", label: "Session" },
  { id: "binding", code: "04", label: "Models" },
] as const;

function useElapsedSeconds(active: boolean, startedAt?: number): number {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!active) {
      setElapsed(0);
      return;
    }
    const base = startedAt ?? Date.now();
    const tick = () => setElapsed((Date.now() - base) / 1000);
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [active, startedAt]);
  return elapsed;
}

function formatElapsed(seconds: number): string {
  return seconds >= 1 ? `${seconds.toFixed(1)}s` : "";
}

function Widgets({ widgets, placement }: { widgets: Record<string, Widget>; placement: Widget["placement"] }) {
  const entries = Object.entries(widgets).filter(([, w]) => w.placement === placement);
  if (!entries.length) return null;
  return (
    <div className="widgets">
      {entries.map(([key, w]) => (
        <Panel key={key} code={key.toUpperCase()}>
          <pre className="widget-lines">{w.lines.join("\n")}</pre>
        </Panel>
      ))}
    </div>
  );
}

function Header({
  thread,
  view,
  fallbackTitle,
  fallbackCwd,
}: {
  thread?: ThreadSummary;
  view?: View;
  fallbackTitle?: string;
  fallbackCwd?: string;
}) {
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState("");
  const threadId = useStore((s) => s.current)!;
  const home = useStore((s) => s.home);
  const title = view?.state.extTitle || view?.state.title || thread?.title || fallbackTitle || "Thread";
  const cwd = thread?.cwd || fallbackCwd || "";
  const archived = !!thread?.archived;
  const terminalEnabled = useStore((s) => s.terminalEnabled);
  const terminalOpen = useStore((s) => !!s.terminalOpen[threadId]);

  return (
    <header className="thread-head">
      {renaming && view ? (
        <form
          className="thread-head__rename"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) send({ type: "rename", threadId, name: name.trim() });
            setRenaming(false);
          }}
        >
          <input
            className="thread-head__input"
            aria-label="Thread name"
            value={name}
            autoFocus
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setRenaming(false)}
          />
          <Button size="s" type="submit">
            Save
          </Button>
        </form>
      ) : (
        <h1 className="thread-head__title" title={title}>
          {title}
        </h1>
      )}
      <span className="thread-head__cwd" title={cwd}>
        {cwd ? tildify(cwd, home) : ""}
      </span>
      <span className="thread-head__actions">
        {terminalEnabled && (
          <Button
            size="s"
            variant={terminalOpen ? "secondary" : "ghost"}
            code="TTY"
            aria-pressed={terminalOpen}
            title="Terminal in this thread's folder (Ctrl+`)"
            onClick={() => toggleTerminal(threadId)}
          >
            Terminal
          </Button>
        )}
        {view && (
          <Menu
            size="s"
            variant="ghost"
            align="right"
            label="Thread"
            items={[
              { value: "rename", label: "Rename" },
              { value: "archive", label: archived ? "Unarchive" : "Archive" },
            ]}
            onSelect={(v) => {
              if (v === "rename") {
                setName(thread?.name ?? title);
                setRenaming(true);
              } else if (v === "archive") {
                send({ type: "archive", threadId, archived: !archived });
              }
            }}
          />
        )}
      </span>
    </header>
  );
}

function LoadingState({ progress, startedAt }: { progress: ThreadProgress; startedAt?: number }) {
  const elapsed = useElapsedSeconds(true, startedAt);
  const elapsedText = formatElapsed(elapsed);
  const steps = LOAD_STEPS.map((s, idx) => {
    const n = idx + 1;
    const status: "done" | "active" | "pending" = n < progress.step ? "done" : n === progress.step ? "active" : "pending";
    return { ...s, status };
  });
  return (
    <div className="thread-loading" role="status" aria-live="polite">
      <div className="thread-loading__head">
        <GridLoader label={progress.label} />
        <span className="thread-loading__meta">
          {progress.step}/{progress.total}
          {elapsedText ? ` · ${elapsedText}` : ""}
        </span>
      </div>
      <Stepper steps={steps} active={progress.step - 1} label="Session startup progress" />
      {progress.detail && <div className="thread-loading__detail">{progress.detail}</div>}
    </div>
  );
}

function WarmingStrip({ progress, startedAt }: { progress: ThreadProgress; startedAt?: number }) {
  const elapsed = useElapsedSeconds(true, startedAt);
  const elapsedText = formatElapsed(elapsed);
  return (
    <div className="warming-strip" role="status" aria-live="polite">
      <GridLoader label={progress.label} cell={5} />
      {progress.detail && <span className="warming-strip__detail">{progress.detail}</span>}
      <span className="warming-strip__meta">
        {progress.step}/{progress.total}
        {elapsedText ? ` · ${elapsedText}` : ""}
      </span>
    </div>
  );
}

function useStickToBottom(dep: unknown) {
  const ref = useRef<HTMLDivElement>(null);
  const stuck = useRef(true);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onScroll = () => {
      stuck.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, []);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && stuck.current) el.scrollTop = el.scrollHeight;
  }, [dep]);
  return ref;
}

export function ThreadView({ threadId }: { threadId: string }) {
  const view = useStore((s) => s.views[threadId]);
  const loadingInfo = useStore((s) => s.loading[threadId]);
  const thread = useStore((s) => s.threads.find((t) => t.id === threadId));
  const models = useStore((s) => s.models);
  const home = useStore((s) => s.home);
  const [draft, setDraft] = useState("");
  const scrollRef = useStickToBottom(view);
  const terminalEnabled = useStore((s) => s.terminalEnabled);
  const terminalOpen = useStore((s) => !!s.terminalOpen[threadId]);

  const busyNow = !!view?.state.busy;
  const submit = (text: string) => {
    if (!text.trim()) return;
    send({ type: "prompt", threadId, text, behavior: busyNow ? "steer" : undefined });
    setDraft("");
  };
  const palette = usePalette({ threadId, draft, setDraft, commands: view?.commands ?? [], submit });

  // Drafts are per thread; extensions can also set the editor text (ctx.ui.setEditorText).
  useEffect(() => setDraft(""), [threadId]);
  const editorSeq = view?.editorText?.seq;
  useEffect(() => {
    if (view?.editorText) setDraft(view.editorText.text);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editorSeq]);

  if (!view) {
    const progress: ThreadProgress = loadingInfo?.progress ?? {
      phase: "resources",
      label: "Opening session",
      step: 2,
      total: 4,
    };
    const fallbackCwd = loadingInfo?.cwd ?? thread?.cwd;
    return (
      <main className="thread">
        <Header thread={thread} fallbackTitle={loadingInfo?.title ?? "New thread"} fallbackCwd={fallbackCwd} />
        <div className="thread__scroll thread__scroll--center">
          <LoadingState progress={progress} startedAt={loadingInfo?.startedAt} />
        </div>
        {terminalEnabled && terminalOpen && <TerminalPanel key={threadId} threadId={threadId} cwd={fallbackCwd} />}
      </main>
    );
  }

  const { state } = view;
  const busy = state.busy;
  const model = state.model;
  const queued = state.queue.steering.length + state.queue.followUp.length;

  const modelItems = models.map((m) => ({ value: `${m.provider}/${m.id}`, label: m.name || m.id, code: m.provider }));
  const modelValue = model ? `${model.provider}/${model.id}` : undefined;
  if (model && !modelItems.some((i) => i.value === modelValue)) {
    modelItems.unshift({ value: modelValue!, label: model.name || model.id, code: model.provider });
  }

  const left = [
    <Metric key="model" label="Model" value={model ? model.id : "NONE"} tone={model ? undefined : "alert"} />,
    <Metric
      key="ctx"
      label="Ctx"
      value={state.stats.contextPercent !== null ? `${Math.round(state.stats.contextPercent)}%` : "--"}
      percent={state.stats.contextPercent ?? undefined}
      tone={state.stats.contextPercent !== null && state.stats.contextPercent > 85 ? "caution" : undefined}
    />,
    <Metric key="tok" label="Tok" value={tokens(state.stats.tokens)} />,
    <Metric key="cost" label="Cost" value={`$${state.stats.cost.toFixed(3)}`} />,
    ...(queued ? [<Metric key="queue" label="Queued" value={String(queued)} tone="caution" />] : []),
    ...Object.entries(view.statuses).map(([key, text]) => <Metric key={`st-${key}`} label={key} value={text} />),
  ];

  const right = [
    ...(state.thinkingLevels.length
      ? [
          <Menu
            key="think"
            size="xs"
            variant="ghost"
            placement="top"
            align="right"
            code="THINK"
            value={state.thinkingLevel}
            items={state.thinkingLevels.map((l) => ({ value: l, label: l }))}
            onSelect={(level) => send({ type: "set_thinking", threadId, level })}
          />,
        ]
      : []),
  ];

  // CyAc's Composer swaps Send for Stop while busy. Once there is text, show Send again
  // (it steers the running agent) and keep Stop next to it.
  const showStop = busy && !draft.trim();

  return (
    <main className="thread">
      <Header thread={thread} view={view} />
      <div className="thread__scroll" ref={scrollRef}>
        <Transcript
          threadId={threadId}
          messages={view.messages}
          streamingIndex={view.streamingIndex}
          toolRuns={view.toolRuns}
          notices={view.notices}
          pendingUi={view.pendingUi}
          busy={busy}
        />
        {view.messages.length === 0 && !busy && view.notices.length === 0 && view.pendingUi.length === 0 && (
          <div className="empty">
            <span className="empty__caption">[READY]</span>
            <span className="empty__sub">{thread ? tildify(thread.cwd, home) : ""}</span>
          </div>
        )}
      </div>
      {terminalEnabled && terminalOpen && <TerminalPanel key={threadId} threadId={threadId} cwd={thread?.cwd} />}
      <div className="thread__bottom">
        {view.loading && <WarmingStrip progress={view.loading} startedAt={loadingInfo?.startedAt} />}
        <Widgets widgets={view.widgets} placement="aboveEditor" />
        <div className="composer-wrap" onKeyDownCapture={palette.onKeyDownCapture}>
          {palette.element}
        <Composer
          value={draft}
          onChange={setDraft}
          onSubmit={submit}
          busy={showStop}
          onStop={() => send({ type: "abort", threadId })}
          submitLabel={busy ? "Steer" : "Send"}
          placeholder={busy ? "Steer the running agent, or Stop" : "Message pi. Type / for commands."}
          tools={
            <>
              {modelItems.length > 0 && (
                <Menu
                  size="s"
                  variant="ghost"
                  placement="top"
                  value={modelValue}
                  label={model ? undefined : "Model"}
                  items={modelItems}
                  onSelect={(v) => {
                    const [provider, ...rest] = v.split("/");
                    send({ type: "set_model", threadId, provider: provider!, modelId: rest.join("/") });
                  }}
                />
              )}
              {busy && !showStop && (
                <Button size="s" variant="ghost" onClick={() => send({ type: "abort", threadId })}>
                  Stop
                </Button>
              )}
            </>
          }
        />
        </div>
        <Widgets widgets={view.widgets} placement="belowEditor" />
        <StatusBar left={left} right={right} label="Session status" />
      </div>
    </main>
  );
}
