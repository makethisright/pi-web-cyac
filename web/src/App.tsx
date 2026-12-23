import { useEffect, useState } from "react";
import { Badge, Button, GridLoader } from "./cyac";
import { Sidebar } from "./components/Sidebar";
import { ThreadView } from "./components/ThreadView";
import { Logo } from "./components/Logo";
import { useStore } from "./store";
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
      </div>
    </main>
  );
}

export function App() {
  const current = useStore((s) => s.current);
  const connected = useStore((s) => s.connected);
  const everConnected = useStore((s) => s.everConnected);
  const info = useBrandInfo();
  const [navOpen, setNavOpen] = useState(false);

  useEffect(() => {
    const title = useStore.getState().threads.find((t) => t.id === current)?.title;
    document.title = title ? `${title} · pi` : `pi · ${info.wordmark}`;
  }, [current, info.wordmark]);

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
        {current ? <ThreadView key={current} threadId={current} /> : <Splash />}
      </div>
      <Errors />
    </div>
  );
}
