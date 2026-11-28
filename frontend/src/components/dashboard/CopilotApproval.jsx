import { useRef, useState } from "react";
import { fetchForSession } from "../../utils/browserSession.js";

const API = import.meta.env.VITE_API_URL || "http://localhost:5143";
const labels = { create: "Create task", priority: "Change priority", reschedule: "Reschedule task" };

export default function CopilotApproval({ action, token, onUnauthorized, onApplied, onDismiss, disabled }) {
  const [title, setTitle] = useState(action.title ?? "");
  const [priority, setPriority] = useState(action.priority ?? "Medium");
  const [date, setDate] = useState(action.dueDate ?? "");
  const [status, setStatus] = useState("review");
  const [error, setError] = useState("");
  const submitting = useRef(false);
  const creating = action.kind === "create";
  const rescheduling = action.kind === "reschedule";

  async function apply(event) {
    event.preventDefault();
    if (disabled || submitting.current || status !== "review") return;
    submitting.current = true;
    setStatus("saving");
    setError("");
    try {
      const response = await fetchForSession(API + "/api/ai/copilot/actions/apply", {
        method: "POST",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({
          confirm: true, token: action.token,
          title: creating ? title.trim() : null,
          priority: rescheduling ? null : priority,
          dueDate: creating || rescheduling ? date || null : null,
        }),
      });
      if (response.status === 401) { onUnauthorized?.(token); return; }
      if (response.status === 404 || response.status === 409) {
        setStatus("stale");
        setError("The task changed or is no longer available. Ask Copilot for a new proposal.");
        return;
      }
      if (response.status === 400) throw new Error("This proposal may have expired. Review the fields or ask Copilot again.");
      if (!response.ok) throw new Error("Could not confirm the change. You can safely retry.");
      const result = await response.json();
      setStatus(result.alreadyApplied ? "already-applied" : "applied");
      void onApplied?.();
    } catch (failure) {
      setError(failure instanceof TypeError ? "Connection interrupted. You can safely retry." : failure.message);
    } finally {
      submitting.current = false;
      setStatus(current => current === "saving" ? "review" : current);
    }
  }

  if (status === "applied") return <p role="status">Change applied.</p>;
  if (status === "already-applied") return <p role="status">This proposal was already applied.</p>;
  return <form className="copilot-approval" aria-label={"Review: " + labels[action.kind]} onSubmit={apply}>
    <strong>{labels[action.kind]}</strong>
    {!creating && <p>{action.taskTitle}</p>}
    {action.kind === "priority" && <small>Current priority · {action.currentPriority}</small>}
    {rescheduling && <small>Current due date · {action.currentDueDate || "None"}</small>}
    <fieldset disabled={status !== "review" || disabled}>
      {creating && <label>Task title<input value={title} onChange={event => setTitle(event.target.value)} maxLength={100} required /></label>}
      {!rescheduling && <label>Priority<select value={priority} onChange={event => setPriority(event.target.value)}>
        <option>Low</option><option>Medium</option><option>High</option>
      </select></label>}
      {(creating || rescheduling) && <label>Due date<input type="date" value={date}
        onChange={event => setDate(event.target.value)} required={rescheduling} /></label>}
      <button type="submit" disabled={creating && !title.trim()}>Confirm change</button>
    </fieldset>
    <button type="button" onClick={onDismiss} disabled={status === "saving"}>Dismiss proposal</button>
    {status === "saving" && <p role="status">Applying change…</p>}
    {error && <p role="alert">{error}</p>}
  </form>;
}
