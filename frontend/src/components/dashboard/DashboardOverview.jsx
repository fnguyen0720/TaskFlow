import { useLanguage } from "../../i18n/Language.jsx";
export default function DashboardOverview({ activeCount, completedCount, overdueCount, dueTodayCount, completionRate }) {
  const { t, language } = useLanguage();
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  return (
    <>
      <section className="dashboard-intro">
        <div>
          <h2>{t(greeting)}.</h2>
        </div>
        <span className="today-chip">{new Date().toLocaleDateString(language === "vi" ? "vi" : undefined, { weekday: "short", month: "short", day: "numeric" })}</span>
      </section>
      <section className="overview" aria-label={t("Task summary")}>
        <article className="overview-card overview-card-today">
          <span className="overview-label"><span aria-hidden="true">◷</span> {t("Due today")}</span>
          <span className="overview-value">{dueTodayCount}</span>
        </article>
        <article className="overview-card">
          <span className="overview-label"><span aria-hidden="true">☰</span> {t("To do")}</span>
          <span className="overview-value">{activeCount}</span>
        </article>
        <article className="overview-card">
          <span className="overview-label"><span aria-hidden="true">✓</span> {t("Completed")}</span>
          <span className="overview-value">{completedCount}</span>
          <div className="completion-visual" role="progressbar" aria-label={t("Overall task completion")}
            aria-valuenow={completionRate} aria-valuemin={0} aria-valuemax={100}>
            <svg className="completion-ring" viewBox="0 0 64 64" aria-hidden="true" focusable="false">
              <circle className="completion-ring-track" cx="32" cy="32" r="26" />
              <circle className="completion-ring-fill" cx="32" cy="32" r="26"
                style={{ strokeDasharray: `${completionRate * 1.63363} 163.363` }} />
            </svg>
            <span className="completion-ring-label">{completionRate}%</span>
          </div>
        </article>
        <article className="overview-card">
          <span className="overview-label"><span aria-hidden="true">!</span> {t("Overdue")}</span>
          <span className="overview-value overdue-value">{overdueCount}</span>
        </article>
      </section>
    </>
  );
}
