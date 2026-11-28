import { useLanguage } from "../../i18n/Language.jsx";
import { getDailyFocus } from "../../utils/notificationCenter.js";

export default function DailyFocus({ tasks, onOpenTask, onView }) {
  const { t } = useLanguage();
  const focus = getDailyFocus(tasks);
  return (
    <section className="daily-focus" aria-label={t("Daily focus")}>
      <div className="daily-focus-heading">
        <div><h2>{t("Up next")}</h2></div>
        <button type="button" onClick={() => onView("today")}>{t("View today")}</button>
      </div>
      <div className="daily-focus-stats">
        <span><strong>{focus.overdue}</strong> {t("overdue")}</span>
        <span><strong>{focus.dueToday}</strong> {t("due today")}</span>
      </div>
      {focus.priorityTasks.length > 0 ?
        <ul className="daily-focus-list">
          {focus.priorityTasks.map(task => (
            <li key={task.id}>
              <button type="button" onClick={() => onOpenTask(task.id)}>
                <span className="daily-focus-title">{task.title}</span>
                <span className="daily-focus-date">{task.dueDate?.slice(0, 10)}</span>
                <span className={`daily-focus-priority priority-${(task.priority || "medium").toLowerCase()}`}>
                  {t(task.priority || "Medium")}</span>
              </button>
            </li>
          ))}
        </ul> :
        <p className="daily-focus-empty">{t("All clear for now.")}</p>}
    </section>
  );
}
