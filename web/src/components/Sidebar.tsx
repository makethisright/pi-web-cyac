import { useState } from "react";
import type { ThreadSummary } from "../../../shared/protocol";
import { Badge, Button, Field, GridLoader, Icon, Menu } from "../cyac";
import { send } from "../socket";
import { beginCreateThread, STANDALONE_TERMINAL_KEY, toggleTerminal, useStore } from "../store";
import { useBrandInfo } from "../theme";
import { ago, basename, pad, tildify } from "./format";
import { Logo } from "./Logo";
import { SettingsModal } from "./SettingsModal";

const STALE_DAYS = [1, 3, 7, 14, 30] as const;
const DAY_MS = 86_400_000;

function staleIds(threads: ThreadSummary[], days: number): string[] {
  const cutoff = Date.now() - days * DAY_MS;
  return threads
    .filter((t) => !t.archived && !t.busy && !t.needsInput && Date.parse(t.modified) < cutoff)
    .map((t) => t.id);
}

function ThreadRow({ t, index, active }: { t: ThreadSummary; index: number; active: boolean }) {
  return (
    <li className="thread-item">
      <a
        href={`#/t/${encodeURIComponent(t.id)}`}
        className={`thread-row${active ? " thread-row--active" : ""}`}
        aria-current={active ? "page" : undefined}
      >
        <span className="thread-row__top">
          <span className="thread-row__index">{pad(index + 1)}</span>
          <span className="thread-row__title">{t.title}</span>
        </span>
        <span className="thread-row__meta">
          <span className="thread-row__cwd" title={t.cwd}>
            {basename(t.cwd) || "/"}
          </span>
          <span className="thread-row__spacer" />
          {t.needsInput ? (
            <Badge tone="caution" dot>
              Needs input
            </Badge>
          ) : t.busy ? (
            <Badge tone="accent" dot>
              Running
            </Badge>
          ) : (
            <span className="thread-row__ago">{ago(t.modified)}</span>
          )}
        </span>
      </a>
      <button
        type="button"
        className="thread-item__archive"
        aria-label={t.archived ? `Unarchive ${t.title}` : `Archive ${t.title}`}
        title={t.archived ? "Unarchive" : "Archive"}
        onClick={(e) => {
          e.stopPropagation();
          send({ type: "archive", threadId: t.id, archived: !t.archived });
        }}
      >
        {t.archived ? (
          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" strokeLinejoin="miter" aria-hidden="true">
            <path d="M4 9h16v11H4z" />
            <path d="M2 5h20v4H2z" />
            <path d="M12 17v-5m-3 2 3-3 3 3" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" strokeLinejoin="miter" aria-hidden="true">
            <path d="M4 9h16v11H4z" />
            <path d="M2 5h20v4H2z" />
            <path d="M9 13h6" />
          </svg>
        )}
      </button>
    </li>
  );
}

export function Sidebar({ onPicked }: { onPicked?: () => void }) {
  const threads = useStore((s) => s.threads);
  const loaded = useStore((s) => s.threadsLoaded);
  const current = useStore((s) => s.current);
  const defaultCwd = useStore((s) => s.defaultCwd);
  const home = useStore((s) => s.home);
  const creatingThread = useStore((s) => s.creatingThread);
  const terminalEnabled = useStore((s) => s.terminalEnabled);
  const termKey = current ?? STANDALONE_TERMINAL_KEY;
  const termOpen = useStore((s) => !!s.terminalOpen[termKey]);
  const info = useBrandInfo();
  const [creating, setCreating] = useState(false);
  const [cwd, setCwd] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const visible = threads.filter((t) => (showArchived ? t.archived : !t.archived));
  const archivedCount = threads.filter((t) => t.archived).length;
  const staleItems = showArchived
    ? []
    : STALE_DAYS.map((d) => ({ days: d, ids: staleIds(threads, d) }))
        .filter((x) => x.ids.length > 0)
        .map((x) => ({ value: String(x.days), label: `Older than ${x.days}d`, code: pad(x.ids.length) }));

  const create = () => {
    if (creatingThread) return;
    const targetCwd = cwd.trim() || defaultCwd;
    const reqId = beginCreateThread(targetCwd);
    send({ type: "create_thread", cwd: targetCwd, reqId });
    setCreating(false);
    setCwd("");
    onPicked?.();
  };

  return (
    <nav className="sidebar" aria-label="Threads">
      <header className="sidebar__head">
        <span className="sidebar__brand">
          {info.lockupSvg ? (
            <Logo svg={info.lockupSvg} className="brand-lockup" title={info.name} />
          ) : (
            <span className="wordmark">{info.name}</span>
          )}
        </span>
        <button
          type="button"
          className={`plus-btn${creating ? " plus-btn--open" : ""}`}
          onClick={() => setCreating((v) => !v)}
          aria-expanded={creating}
          aria-controls="sidebar-new"
          aria-label={creating ? "Cancel new thread" : "New thread"}
          title={creating ? "Cancel" : "New thread"}
        >
          <Icon name="plus" size={16} />
        </button>
      </header>

      {creating && (
        <div className="sidebar__new" id="sidebar-new">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              create();
            }}
          >
            <Field
              label="Working dir"
              code="CWD"
              placeholder={tildify(defaultCwd, home) || defaultCwd}
              value={cwd}
              autoFocus
              onChange={(e) => setCwd(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && setCreating(false)}
              hint="Absolute path on the server. ~ or ~/… resolves to the home directory. Empty uses the default."
            />
            <div className="sidebar__new-actions">
              <Button type="submit" size="s" disabled={!!creatingThread}>
                {creatingThread ? "Starting…" : "Start"}
              </Button>
              <Button variant="ghost" size="s" onClick={() => setCreating(false)}>
                Cancel
              </Button>
            </div>
          </form>
        </div>
      )}

      <div className="sidebar__label">
        <span>{showArchived ? "Archived" : "Threads"}</span>
        <span className="sidebar__label-end">
          {staleItems.length > 0 && (
            <Menu
              size="xs"
              variant="ghost"
              align="right"
              label="Archive stale"
              items={staleItems}
              onSelect={(v) => {
                const ids = staleIds(threads, Number(v));
                if (ids.length) send({ type: "archive_many", threadIds: ids, archived: true });
              }}
            />
          )}
          <span>{pad(visible.length)}</span>
        </span>
      </div>

      <ul className="thread-list" onClick={() => onPicked?.()}>
        {creatingThread && !showArchived && (
          <li className="thread-item thread-item--creating" role="status" aria-live="polite">
            <div className="thread-row thread-row--creating">
              <span className="thread-row__top">
                <GridLoader label="Starting thread" cell={4} />
              </span>
              <span className="thread-row__meta">
                <span className="thread-row__cwd" title={creatingThread.cwd}>
                  {basename(creatingThread.cwd) || "/"}
                </span>
              </span>
            </div>
          </li>
        )}
        {visible.map((t, i) => (
          <ThreadRow key={t.id} t={t} index={i} active={t.id === current} />
        ))}
        {loaded && visible.length === 0 && !creatingThread && (
          <li className="thread-list__empty">{showArchived ? "No archived threads." : "No threads yet. Press + to start one."}</li>
        )}
      </ul>

      <div className="sidebar__foot">
        {(archivedCount > 0 || showArchived) && (
          <Button variant="ghost" size="s" onClick={() => setShowArchived((v) => !v)}>
            {showArchived ? "Back to threads" : `Archived ${pad(archivedCount)}`}
          </Button>
        )}
        <span className="sidebar__foot-spacer" />
        {terminalEnabled && (
          <Button
            variant={termOpen ? "secondary" : "ghost"}
            size="s"
            aria-pressed={termOpen}
            title={current ? "Toggle thread terminal (Ctrl+`)" : "Toggle terminal (Ctrl+`)"}
            onClick={() => {
              toggleTerminal(termKey);
              onPicked?.();
            }}
          >
            <Icon name="terminal" size={14} /> TTY
          </Button>
        )}
        <Button variant="ghost" size="s" onClick={() => setSettingsOpen(true)} aria-haspopup="dialog">
          <Icon name="settings" size={14} /> Settings
        </Button>
      </div>
      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </nav>
  );
}

