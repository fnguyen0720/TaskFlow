import { useEffect, useState } from "react";
import { LanguageSelect, useLanguage } from "../../i18n/Language.jsx";
import { SESSION_KEY } from "../../utils/browserSession.js";
import { OFFLINE_KEY, OFFLINE_MAX_AGE, readOfflineTasks } from "../../utils/offlineTasks.js";

export default function OfflineWorkspace({ onSignOut }) {
  const { t, language } = useLanguage();
  const [copy, setCopy] = useState(readOfflineTasks);
  useEffect(() => {
    const refresh = event => {
      if (!event || event.key === OFFLINE_KEY || event.key === SESSION_KEY || event.key === null)
        setCopy(readOfflineTasks());
    };
    window.addEventListener("storage", refresh);
    const timer = copy && setTimeout(refresh, Math.max(0, copy.savedAt + OFFLINE_MAX_AGE - Date.now()));
    return () => {
      window.removeEventListener("storage", refresh);
      clearTimeout(timer);
    };
  }, [copy]);

  return <main className="app offline-workspace">
    <header className="dashboard-header">
      <h1>TaskFlow</h1>
      <div className="dashboard-header-actions">
        <LanguageSelect />
        {copy && <button type="button" className="logout-button" onClick={() => {
          onSignOut();
          setCopy(null);
        }}>{t("Log out ↗")}</button>}
      </div>
    </header>
    <section aria-label={t("Offline task list")}>
      <h2>{t("Offline")}</h2>
      {copy ? <>
        <p>{t("Read-only copy. Reconnect to make changes.")}</p>
        <p>{t("Last synced")} · <time dateTime={new Date(copy.savedAt).toISOString()}>
          {new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" }).format(copy.savedAt)}
        </time></p>
        {copy.tasks.length ? <ul className="offline-tasks">{copy.tasks.map(task =>
          <li key={task.id}>
            <strong>{task.completed ? <s>{task.title}</s> : task.title}</strong>
            <span>{[task.completed ? t("Completed") : t("To do"), task.priority && t(task.priority),
              typeof task.dueDate === "string" && task.dueDate.slice(0, 10)].filter(Boolean).join(" · ")}</span>
          </li>
        )}</ul> : <p>{t("The saved task list is empty.")}</p>}
      </> : <p>{t("No saved task list is available. Connect to the internet to open your workspace.")}</p>}
    </section>
  </main>;
}
