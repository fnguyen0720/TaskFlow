import { useRef, useState } from "react";
import { useLanguage } from "../../i18n/Language.jsx";
import { fetchForSession } from "../../utils/browserSession.js";

const API = import.meta.env.VITE_API_URL || "http://localhost:5143";

export default function CopilotBatchReceipt({ receipt, token, onUnauthorized, onUndone }) {
  const { t } = useLanguage();
  const [status, setStatus] = useState("ready");
  const [error, setError] = useState("");
  const pending = useRef(false);

  async function undo() {
    if (pending.current || status !== "ready") return;
    pending.current = true;
    setStatus("saving");
    setError("");
    try {
      const response = await fetchForSession(API + "/api/ai/copilot/actions/batch/undo", {
        method: "POST",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ token: receipt.undoToken }),
      });
      if (response.status === 401) { onUnauthorized?.(token); return; }
      if (response.status === 409) {
        const { taskTitle } = await response.json();
        setStatus("unavailable");
        setError(t("{task} changed after approval. No changes were undone.", { task: taskTitle }));
        return;
      }
      if (response.status === 400 || response.status === 404) {
        setStatus("unavailable");
        setError(t("This undo is no longer available."));
        return;
      }
      if (!response.ok) throw new Error();
      setStatus("undone");
      void onUndone?.();
    } catch {
      setError(t("Could not undo changes. Try again."));
    } finally {
      pending.current = false;
      setStatus(current => current === "saving" ? "ready" : current);
    }
  }

  if (status === "undone") return <p role="status">{t("Batch changes undone.")}</p>;
  const date = value => value ? value.slice(0, 10) : t("No due date");
  return <section className="copilot-approval" aria-label={t("Applied batch")}>
    <strong>{t("Applied batch")}</strong>
    <ul>
      {receipt.changes.map((item, index) => <li key={index}>
        <strong>{item.taskTitle}</strong>
        {item.priority && <div>{t("Priority")} · {t(item.previousPriority)} → {t(item.priority)}</div>}
        {item.dateChanged && <div>{t("Due date")} · {date(item.previousDueDate)} → {date(item.dueDate)}</div>}
      </li>)}
    </ul>
    {status !== "unavailable" && <button type="button" disabled={status === "saving"} onClick={() => void undo()}>
      {t(status === "saving" ? "Undoing changes…" : "Undo changes")}
    </button>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
