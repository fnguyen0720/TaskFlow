import { useLanguage } from "../../i18n/Language.jsx";
import { useRef, useState } from "react";
import { fetchForSession } from "../../utils/browserSession.js";

const API = import.meta.env.VITE_API_URL || "http://localhost:5143";
const labels = { create: "Create task", priority: "Change priority", reschedule: "Reschedule task" };

export default function CopilotApproval({ action, batch, token, onUnauthorized, onApplied, onBatchApplied, onDismiss, disabled }) {
  const { t } = useLanguage();
  const proposals = batch?.changes ?? [action];
  const [edits, setEdits] = useState(() => proposals.map(item => ({
    selected: true, title: item.title ?? "", priority: item.priority ?? "Medium", date: item.dueDate ?? "",
  })));
  const [status, setStatus] = useState("review");
  const [error, setError] = useState("");
  const submitting = useRef(false);
  const selected = edits.flatMap((edit, index) => {
    if (!edit.selected) return [];
    const kind = proposals[index].kind;
    return [{
      index, title: kind === "create" ? edit.title.trim() : null,
      priority: kind === "reschedule" ? null : edit.priority,
      dueDate: kind === "priority" ? null : edit.date || null,
    }];
  });

  function change(index, patch) {
    setEdits(current => current.map((item, position) => position === index ? { ...item, ...patch } : item));
  }

  async function apply(event) {
    event.preventDefault();
    if (disabled || submitting.current || status !== "review" || !selected.length) return;
    submitting.current = true;
    setStatus("saving");
    setError("");
    try {
      const response = await fetchForSession(API + "/api/ai/copilot/actions/" + (batch ? "batch" : "apply"), {
        method: "POST",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify(batch
          ? { confirm: true, token: batch.token, changes: selected.map(({ index, priority, dueDate }) => ({ index, priority, dueDate })) }
          : { confirm: true, token: action.token, title: selected[0].title,
            priority: selected[0].priority, dueDate: selected[0].dueDate }),
      });
      if (response.status === 401) { onUnauthorized?.(token); return; }
      if (response.status === 404 || response.status === 409) {
        setStatus("stale");
        setError("A selected task changed or is no longer available. Ask Copilot for a new proposal.");
        return;
      }
      if (response.status === 400) throw new Error("This proposal may have expired. Review the fields or ask Copilot again.");
      if (!response.ok) throw new Error("Could not confirm the change. You can safely retry.");
      const result = await response.json();
      if (batch && typeof result.undoToken === "string" && Array.isArray(result.changes) && result.changes.length)
        onBatchApplied?.({ undoToken: result.undoToken, changes: result.changes });
      setStatus(result.alreadyApplied ? "already-applied" : "applied");
      void onApplied?.();
    } catch (failure) {
      setError(failure instanceof TypeError ? "Connection interrupted. You can safely retry." : failure.message);
    } finally {
      submitting.current = false;
      setStatus(current => current === "saving" ? "review" : current);
    }
  }

  if (status === "applied") return <p role="status">{t(batch ? "Selected changes applied." : "Change applied.")}</p>;
  if (status === "already-applied") return <p role="status">This proposal was already applied.</p>;
  const locked = status !== "review" || disabled;
  return <form className="copilot-approval" aria-label={batch ? t("Review task changes") : "Review: " + t(labels[action.kind])} onSubmit={apply}>
    {batch && <strong>{t("Review task changes")}</strong>}
    {proposals.map((item, index) => {
      const edit = edits[index];
      const creating = item.kind === "create";
      const rescheduling = item.kind === "reschedule";
      return <div className={batch ? "copilot-batch-item" : undefined} key={index}>
        {batch ? <label className="copilot-batch-select">
          <input type="checkbox" checked={edit.selected} disabled={locked}
            onChange={event => change(index, { selected: event.target.checked })} />
          <strong>{t(labels[item.kind])} · {item.taskTitle}</strong>
        </label> : <><strong>{t(labels[item.kind])}</strong>{!creating && <p>{item.taskTitle}</p>}</>}
        {item.kind === "priority" && <small>Current priority · {item.currentPriority}</small>}
        {rescheduling && <small>Current due date · {item.currentDueDate || "None"}</small>}
        <fieldset disabled={locked || !edit.selected}>
          {creating && <label>{t("Task title")}<input value={edit.title} onChange={event => change(index, { title: event.target.value })} maxLength={100} required /></label>}
          {!rescheduling && <label>{t("Priority")}<select value={edit.priority} onChange={event => change(index, { priority: event.target.value })}>
            <option value="Low">{t("Low")}</option><option value="Medium">{t("Medium")}</option><option value="High">{t("High")}</option>
          </select></label>}
          {(creating || rescheduling) && <label>{t("Due date")}<input type="date" value={edit.date}
            onChange={event => change(index, { date: event.target.value })} required={rescheduling} /></label>}
          {!batch && <button type="submit" disabled={creating && !edit.title.trim()}>{t("Confirm change")}</button>}
        </fieldset>
      </div>;
    })}
    {batch && <button type="submit" disabled={locked || !selected.length}>{t("Confirm selected changes")} ({selected.length})</button>}
    <button type="button" onClick={onDismiss} disabled={status === "saving"}>{t("Dismiss proposal")}</button>
    {status === "saving" && <p role="status">{t("Applying changes…")}</p>}
    {error && <p role="alert">{error}</p>}
  </form>;
}
