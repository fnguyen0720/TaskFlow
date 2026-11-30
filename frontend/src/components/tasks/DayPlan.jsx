import { useState } from "react";
import { useLanguage } from "../../i18n/Language.jsx";
import { fetchForSession } from "../../utils/browserSession.js";
import { clockLabel, clockMinutes, createDayPlan, moveBlock } from "../../utils/timeBlocks.js";

const API = import.meta.env.VITE_API_URL || "http://localhost:5143";

function localDate(now = new Date()) {
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map(value => String(value).padStart(2, "0")).join("-");
}

function readPlan(storageKey, date) {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey + ":" + date));
    if (Number.isInteger(value?.start) && Number.isInteger(value.end) &&
        Array.isArray(value.blocks) && Array.isArray(value.remaining)) return value;
  } catch { /* A missing or unreadable plan can be rebuilt. */ }
  return null;
}

export default function DayPlan({ tasks, token, storageKey, onUnauthorized, onOpenTask }) {
  const { t } = useLanguage();
  const [date, setDate] = useState(localDate);

  return <section className="day-plan" aria-label={t("Plan my day")}>
    <label>{t("Plan date")} <input type="date" required value={date}
      onChange={event => { if (event.target.value) setDate(event.target.value); }} /></label>
    <PlanEditor key={date} storageKey={storageKey} date={date} tasks={tasks}
      token={token} onUnauthorized={onUnauthorized} onOpenTask={onOpenTask}
      save={plan => localStorage.setItem(storageKey + ":" + date, JSON.stringify(plan))} />
  </section>;
}

function planEstimates(plan) {
  return Object.fromEntries([...plan.blocks, ...plan.remaining].map(item => [item.taskId, item.duration]));
}

function PlanEditor({ storageKey, date, tasks, token, save, onUnauthorized, onOpenTask }) {
  const { t } = useLanguage();
  const [saved, setSaved] = useState(() => readPlan(storageKey, date));
  const [preview, setPreview] = useState(null);
  const [editing, setEditing] = useState(!saved);
  const [start, setStart] = useState(saved ? clockLabel(saved.start) : "09:00");
  const [end, setEnd] = useState(saved ? clockLabel(saved.end) : "10:30");
  const [estimates, setEstimates] = useState(() => saved ? planEstimates(saved) : {});
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const plan = preview ?? saved;
  const byId = new Map(tasks.map(task => [task.id, task]));

  async function previewPlan(event) {
    event.preventDefault();
    setError("");
    setMessage("");
    setPreview(null);
    const from = clockMinutes(start);
    const to = clockMinutes(end);
    if (!Number.isInteger(from) || !(to > from)) {
      setError("End time must be after start time.");
      return;
    }
    setPending(true);
    try {
      const response = await fetchForSession(API + "/api/tasks/blocked", {
        headers: { Authorization: "Bearer " + token }, cache: "no-store",
      });
      if (response.status === 401) { onUnauthorized(token); return; }
      if (!response.ok) throw new Error();
      const blockedIds = await response.json();
      setPreview(createDayPlan(tasks, estimates, blockedIds, date, from, to));
    } catch {
      setError("Could not check task dependencies. Try again.");
    } finally {
      setPending(false);
    }
  }

  function approve(next) {
    try {
      save(next);
    } catch {
      setError("Could not save your plan on this device.");
      return;
    }
    setSaved(next);
    setPreview(null);
    setEditing(false);
    setError("");
    setMessage("Day plan saved on this device.");
  }

  function move(taskId, minutes) {
    const next = moveBlock(plan, taskId, minutes);
    if (!next) { setError("Choose a time within your available hours that does not overlap another block."); return; }
    approve(next);
  }

  return <>
    {editing && <form onSubmit={previewPlan}>
      <fieldset disabled={pending} onChange={() => setPreview(null)}>
        <legend>{t("Available hours")}</legend>
        <div className="day-plan-hours">
          <label>{t("Start time")} <input type="time" required value={start} onChange={event => setStart(event.target.value)} /></label>
          <label>{t("End time")} <input type="time" required value={end} onChange={event => setEnd(event.target.value)} /></label>
        </div>
        <p>{t("Enter minutes for each task you want to schedule.")}</p>
        <div className="day-plan-estimates">
          {tasks.filter(task => !task.completed).map(task => <label key={task.id}>
            <span>{task.title}</span>
            <input type="number" min="5" max="1439" placeholder={t("Minutes")} value={estimates[task.id] ?? ""}
              onChange={event => setEstimates(current => ({ ...current, [task.id]: event.target.value }))} />
          </label>)}
        </div>
        <button type="submit" disabled={!tasks.some(task => !task.completed && estimates[task.id])}>{t(pending ? "Checking dependencies…" : "Preview day plan")}</button>
      </fieldset>
    </form>}
    {plan && <div className="day-plan-results">
      <h3>{t(preview ? "Schedule preview" : "Planned focus blocks")}</h3>
      <p>{clockLabel(plan.start)}–{clockLabel(plan.end)} · {t("{count} min free", {
        count: plan.end - plan.start - plan.blocks.reduce((total, block) => total + block.duration, 0),
      })}</p>
      <DayTimeline plan={plan} move={!preview && !editing ? move : null} />
      <ol className="day-plan-blocks">
        {plan.blocks.map(block => <li key={block.taskId}>
          <strong>{clockLabel(block.start)}–{clockLabel(block.start + block.duration)}</strong>
          {byId.has(block.taskId)
            ? <button type="button" onClick={() => onOpenTask(block.taskId)}>{byId.get(block.taskId).title}</button>
            : <span>{t("Task no longer available")}</span>}
          {!preview && !editing && <label>{t("Move block")}
            <input type="time" key={block.start} defaultValue={clockLabel(block.start)}
              onBlur={event => {
                if (event.target.value === clockLabel(block.start)) return;
                move(block.taskId, clockMinutes(event.target.value));
                event.target.value = clockLabel(block.start);
              }}
              onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }} />
          </label>}
        </li>)}
      </ol>
      {plan.remaining.length > 0 && <><h4>{t("Unscheduled tasks")}</h4>
        <ul>{plan.remaining.map(item => <li key={item.taskId}>
          {byId.get(item.taskId)?.title ?? t("Task no longer available")} · {t(item.blocked ? "Waiting on a prerequisite" : "Could not fit in available hours")}
        </li>)}</ul></>}
      {preview ? <button type="button" className="day-plan-approve" onClick={() => approve(preview)}>{t("Approve day plan")}</button>
        : !editing && <button type="button" onClick={() => { setEditing(true); setMessage(""); }}>{t("Edit day plan")}</button>}
      {saved && editing && <button type="button" onClick={() => {
        setPreview(null); setEditing(false); setError("");
        setStart(clockLabel(saved.start)); setEnd(clockLabel(saved.end));
        setEstimates(planEstimates(saved));
      }}>{t("Cancel")}</button>}
    </div>}
    {error && <p role="alert">{t(error)}</p>}
    {message && <p role="status">{t(message)}</p>}
  </>;
}

function DayTimeline({ plan, move }) {
  const { t } = useLanguage();
  const minutes = plan.end - plan.start;
  return <div className="day-plan-timeline" aria-label={t("Focus timeline")}
    onDragOver={event => { if (move && event.dataTransfer.types.includes("application/x-taskflow-block")) event.preventDefault(); }}
    onDrop={event => {
      if (!move || !event.dataTransfer.types.includes("application/x-taskflow-block")) return;
      event.preventDefault();
      const [id, offset] = event.dataTransfer.getData("application/x-taskflow-block").split(":").map(Number);
      const bounds = event.currentTarget.getBoundingClientRect();
      const fraction = (event.clientX - bounds.left - offset) / bounds.width;
      move(id, plan.start + Math.round(fraction * minutes / 5) * 5);
    }}>
    {plan.blocks.map(block => <span key={block.taskId} draggable={Boolean(move)}
      title={clockLabel(block.start)}
      onDragStart={event => {
        const offset = event.clientX - event.currentTarget.getBoundingClientRect().left;
        event.dataTransfer.setData("application/x-taskflow-block", block.taskId + ":" + offset);
      }}
      style={{ left: ((block.start - plan.start) / minutes) * 100 + "%", width: (block.duration / minutes) * 100 + "%" }} />)}
  </div>;
}
