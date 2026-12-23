import { useState } from "react";
import { Desk } from "./Desk";
import { AccountScreen, LoadErrorScreen, LoadingScreen } from "./Screens";
import { download, readStoredData } from "./storage";
import { usePersistence } from "./usePersistence";

/** Opens the storage of the signed-in account; the desk only sees its data. */
export default function App() {
  const store = usePersistence();
  const [accountChanged, setAccountChanged] = useState(false);
  const { data, workspace, loadError, setLoadError } = store;

  const rescue = async () => {
    try {
      const raw =
        workspace.current && (await readStoredData(workspace.current));
      if (!raw) throw new Error();
      download(
        new Blob([JSON.stringify(raw)], { type: "application/json" }),
        "inkloop-notfallsicherung.json",
      );
    } catch {
      setLoadError(
        "Auch die Notfallsicherung liess sich nicht lesen. Website-Daten bitte nicht löschen.",
      );
    }
  };

  if (store.accountRequired || accountChanged)
    return <AccountScreen changed={accountChanged} />;
  if (loadError)
    return (
      <LoadErrorScreen reason={loadError} onRescue={() => void rescue()} />
    );
  if (!data) return <LoadingScreen />;
  return (
    <Desk
      store={store}
      data={data}
      onAccountChanged={() => setAccountChanged(true)}
    />
  );
}
