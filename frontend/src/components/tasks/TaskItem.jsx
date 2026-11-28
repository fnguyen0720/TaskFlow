import { useLanguage } from "../../i18n/Language.jsx";
import { useEffect, useRef, useState } from "react";
import { formatDueDate, getDueDateClass } from "../../utils/taskUtils.js";
import TaskEditor from "./TaskEditor.jsx";

export default function TaskItem({ task, editing, loadingTask, actions }) {
  const { t, language } = useLanguage();
  const checklist = task.checklist ?? [];
  const checkedCount = checklist.filter(item => item.completed).length;
  const editingThis = editing.id === task.id;
  const busy = loadingTask?.id === task.id || String(task.id).startsWith("temp-");
  const toggling = loadingTask?.id === task.id && loadingTask.action === "toggle";
  const wasToggling = useRef(false);
  const [celebrating, setCelebrating] = useState(false);

  // Celebrate only after a request settles successfully, not on optimistic updates.
  useEffect(() => {
    if (toggling) {
      wasToggling.current = true;
      setCelebrating(false);
      return;
    }
    if (!wasToggling.current) return;
    wasToggling.current = false;
    if (!task.completed) return;
    setCelebrating(true);
    const timeout = setTimeout(() => setCelebrating(false), 650);
    return () => clearTimeout(timeout);
  }, [toggling, task.completed]);

  return (
    <div role="listitem" className={"task " + (task.completed ? "completed " : "") + (editingThis ? "editing " : "") + (celebrating ? "task-just-completed" : "")}>
      <button
        type="button"
        className="complete-button"
        disabled={busy}
        onClick={() => actions.toggle(task.id)}
        aria-label={t(task.completed ? "Mark incomplete: " : "Mark complete: ") + task.title}
      >
        {loadingTask?.id === task.id && loadingTask?.action === "toggle" ? "…" : task.completed ? "✓" : ""}
      </button>
      {editingThis ? (
        <TaskEditor
          task={task}
          editing={editing}
          busy={busy}
          onSave={actions.save}
          onCancel={actions.cancelEditing}
        />
      ) : (
        <>
          <div className="task-title">
            <button type="button" className="task-detail-trigger" disabled={busy}
              onClick={() => actions.openDetails(task.id)} aria-haspopup="dialog">
              {task.title}
            </button>
            {task.recurrenceRule && task.recurrenceRule !== "None" &&
              <span className="task-schedule-label" title="Repeats after completion">↻ {t(task.recurrenceRule)}</span>}
            {task.reminderDaysBefore != null &&
              <span className="task-schedule-label" title="In-app reminder enabled">◷ {t("Reminder")}</span>}
            {checklist.length > 0 && <span className="task-checklist-progress">
              {checkedCount}/{checklist.length} {t("steps")}
            </span>}
          </div>
          {!task.completed && task.dueDate && (
            <span className={"task-due-date " + getDueDateClass(task.dueDate)}>
              {t(formatDueDate(task.dueDate, new Date(), language === "vi" ? "vi" : undefined))}
            </span>
          )}
          {celebrating && <span className="task-completion-feedback" role="status">{t("✓ Done!")}</span>}
          <span className={"priority priority-" + (task.priority || "medium").toLowerCase()}>{t(task.priority || "Medium")}</span>
          <span className="category">{t(task.category || "General")}</span>
          {!task.completed && <button type="button" className="task-focus-button"
            aria-label={t("Focus on ") + task.title} disabled={busy}
            onClick={() => actions.focus(task.id)}>{t("Focus")}</button>}
          <button type="button" className="edit-button" aria-label={t("Edit ") + task.title} disabled={busy} onClick={() => actions.startEditing(task)}>{t("Edit")}</button>
          <button type="button" className="delete-button" aria-label={t("Delete ") + task.title} disabled={busy} onClick={() => actions.delete(task.id)}>{t("Delete")}</button>
        </>
      )}
    </div>
  );
}
