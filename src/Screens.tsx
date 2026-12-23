import type { ReactNode } from "react";
import { Klecks, type KlecksScene } from "./Klecks";

function Screen({
  scene,
  busy,
  children,
}: {
  scene: KlecksScene;
  busy?: boolean;
  children: ReactNode;
}) {
  return (
    <main className="screen" aria-busy={busy}>
      <Klecks scene={scene} size={96} />
      {children}
    </main>
  );
}

export const LoadingScreen = () => (
  <Screen scene="write" busy>
    <p className="muted">Lernhefte werden geladen</p>
  </Screen>
);

/** Without an account there is no private storage; after a switch it is the wrong one. */
export const AccountScreen = ({ changed }: { changed: boolean }) => (
  <Screen scene="wave">
    <h1>{changed ? "Konto gewechselt" : "Bei ChatGPT anmelden"}</h1>
    <p>Inkloop nutzt dein ChatGPT-Konto für den privaten Speicher.</p>
    <a
      className="primary"
      href={changed ? "/" : "/signin-with-chatgpt?return_to=%2F"}
      target="_top"
    >
      {changed ? "Neu öffnen" : "Anmelden"}
    </a>
  </Screen>
);

export const LoadErrorScreen = ({
  reason,
  onRescue,
}: {
  reason: string;
  onRescue: () => void;
}) => (
  <Screen scene="sad">
    <h1>Lernhefte nicht geladen</h1>
    <p>
      Der Speicher liess sich nicht öffnen. Deine Daten wurden nicht verändert.
    </p>
    <p className="muted small">{reason}</p>
    <div className="screen-actions">
      <button className="primary" onClick={() => location.reload()}>
        Erneut versuchen
      </button>
      <button className="secondary" onClick={onRescue}>
        Notfallsicherung herunterladen
      </button>
    </div>
  </Screen>
);
