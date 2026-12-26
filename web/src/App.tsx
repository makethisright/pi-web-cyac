import { useEffect, useState } from "react";
import { Badge, Button, GridLoader, Icon } from "./cyac";
import { Sidebar } from "./components/Sidebar";
import { TerminalPanel } from "./components/TerminalPanel";
import { ThreadView } from "./components/ThreadView";
import { Logo } from "./components/Logo";
import { send } from "./socket";
import { beginCreateThread, STANDALONE_TERMINAL_KEY, toggleTerminal, useStore } from "./store";
import { useBrandInfo } from "./theme";

function Errors() {
  const errors = useStore((s) => s.errors);
  if (!errors.length) return null;
  return (
    <div className="toasts" role="alert">
      {errors.map((e) => (
        <div key={e.id} className="toast">
          <Badge tone="alert" />
          <span>{e.message}</span>
        </div>
      ))}
    </div>
  );
}

function Splash() {
  const info = useBrandInfo();
  const defaultCwd = useStore((s) => s.defaultCwd);
  const terminalEnabled = useStore((s) => s.terminalEnabled);
  const terminalOpen = useStore((s) => !!s.terminalOpen[STANDALONE_TERMINAL_KEY]);
  const creating = useStore((s) => !!s.creatingThread);
  return (
    <main className="thread thread--empty">
      <div className="splash">
        <h1 className="splash__lockup">
          {info.lockupSvg ? (
            <Logo svg={info.lockupSvg} className="splash__lockup-svg" title={info.name} />
          ) : (
            <>
              <Logo svg={info.markSvg} className="splash__logo" />
              <span className="splash__mark">{info.name}</span>
            </>
          )}
        </h1>
        {info.claim && <span className="splash__caption">[{info.claim.toUpperCase()}]</span>}
        <div className="splash__actions">
          <Button
            size="s"
            variant="primary"
            disabled={creating}
            onClick={() => {
              const reqId = beginCreateThread(defaultCwd);
              send({ type: "create_thread", cwd: defaultCwd, reqId });
            }}
          >
            {creating ? "Starting…" : "New thread"}
          </Button>
          {terminalEnabled && (
            <Button
              size="s"
              variant={terminalOpen ? "secondary" : "ghost"}
              code="TTY"
              aria-pressed={terminalOpen}
              title="Open a shell in the default working directory (Ctrl+`)"
              onClick={() => toggleTerminal(STANDALONE_TERMINAL_KEY)}
            >
              <Icon name="terminal" size={14} /> Terminal
            </Button>
          )}
        </div>
      </div>
    </main>
  );
}

export function App() {
  const current = useStore((s) => s.current);
  const connected = useStore((s) => s.connected);
  const everConnected = useStore((s) => s.everConnected);
  const defaultCwd = useStore((s) => s.defaultCwd);
  const terminalEnabled = useStore((s) => s.terminalEnabled);
  const standaloneTerminalOpen = useStore((s) => !!s.terminalOpen[STANDALONE_TERMINAL_KEY]);
  const info = useBrandInfo();
  const [navOpen, setNavOpen] = useState(false);

  useEffect(() => {
    const title = useStore.getState().threads.find((t) => t.id === current)?.title;
    document.title = title ? `${title} · pi` : `pi · ${info.wordmark}`;
  }, [current, info.wordmark]);

  // Ctrl+` toggles the terminal everywhere: thread shell when viewing a thread, standalone shell otherwise.
  useEffect(() => {
    if (!terminalEnabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && !e.altKey && !e.metaKey && e.key === "`") {
        e.preventDefault();
        toggleTerminal(useStore.getState().current ?? STANDALONE_TERMINAL_KEY);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [terminalEnabled]);

  if (!everConnected) {
    return (
      <div className="boot">
        <GridLoader label="Linking" />
      </div>
    );
  }

  return (
    <div className={`app${navOpen ? " app--nav-open" : ""}`}>
      <Sidebar onPicked={() => setNavOpen(false)} />
      <div className="app__main">
        <div className="mobile-bar">
          <Button size="s" variant="ghost" onClick={() => setNavOpen((v) => !v)} aria-expanded={navOpen}>
            Threads
          </Button>
          {info.lockupSvg ? (
            <Logo svg={info.lockupSvg} className="brand-lockup brand-lockup--s" title={info.name} />
          ) : (
            <span className="wordmark wordmark--s">{info.wordmark}</span>
          )}
        </div>
        {!connected && (
          <div className="offline" role="status">
            <Badge tone="caution" dot>
              Link lost
            </Badge>
            <span>Reconnecting to the server.</span>
          </div>
        )}
        {current ? (
          <ThreadView key={current} threadId={current} />
        ) : (
          <>
            <Splash />
            {terminalEnabled && standaloneTerminalOpen && (
              <TerminalPanel key={STANDALONE_TERMINAL_KEY} cwd={defaultCwd} />
            )}
          </>
        )}
      </div>
      <Errors />
    </div>
  );
}
