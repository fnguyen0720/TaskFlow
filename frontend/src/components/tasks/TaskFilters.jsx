import { useLanguage } from "../../i18n/Language.jsx";
import { TASK_CATEGORIES } from "./taskOptions.js";

const STATUS_OPTIONS = [
  { value: "all", label: "All tasks" },
  { value: "active", label: "In progress" },
  { value: "completed", label: "Completed" },
];

export default function TaskFilters({ filters, showStatus, defaultSortLabel }) {
  const { t } = useLanguage();
  const { status, setStatus, search, setSearch, category, setCategory, sort, setSort } = filters;
  return (
    <div className="filters">
      {showStatus && <div className="status-filters" role="group" aria-label={t("Task status")}>
        {STATUS_OPTIONS.map(option => (
          <button
            key={option.value}
            type="button"
            className={status === option.value ? "filter active" : "filter"}
            aria-pressed={status === option.value}
            onClick={() => setStatus(option.value)}
          >
            {t(option.label)}
          </button>
        ))}
      </div>}
      <div className="filter-options">
        <input
          className="search-input"
          type="search"
          placeholder={t("Search tasks…")}
          value={search}
          onChange={event => setSearch(event.target.value)}
          aria-label={t("Search tasks")}
        />
        <select className="filter-select" value={category} onChange={event => setCategory(event.target.value)} aria-label={t("Filter category")}>
          <option value="all">{t("All categories")}</option>
          {TASK_CATEGORIES.map(value => <option key={value} value={value}>{t(value)}</option>)}
        </select>
        <select className="filter-select" value={sort} onChange={event => setSort(event.target.value)} aria-label={t("Sort tasks")}>
          <option value="default">{t(defaultSortLabel)}</option>
          <option value="priority">{t("Priority")}</option>
          <option value="dueDate">{t("Due date")}</option>
          <option value="newest">{t("Newest")}</option>
          <option value="oldest">{t("Oldest")}</option>
        </select>
      </div>
    </div>
  );
}
