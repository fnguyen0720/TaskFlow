import { useLanguage } from "../../i18n/Language.jsx";
import { fetchForSession } from "../../utils/browserSession.js";
import { useEffect, useMemo, useRef, useState } from "react";

const API = import.meta.env.VITE_API_URL || "http://localhost:5143";
import AiCoachOptIn from "./AiCoachOptIn.jsx";
import { getPlanningAnalytics, getProductivityInsights } from "../../utils/productivityInsights.js";

const DUE_STATES = [
  { key: "overdue", label: "Overdue" },
  { key: "today", label: "Due today" },
  { key: "upcoming", label: "Upcoming" },
  { key: "unscheduled", label: "Unscheduled" },
];

export default function ProductivityInsights({ tasks, token, onUnauthorized, onOpenTask, history, refreshHistory }) {
  const { t, language } = useLanguage();
  const [expanded, setExpanded] = useState(false);
  const unauthorizedRef = useRef(onUnauthorized);
  unauthorizedRef.current = onUnauthorized;
  const [bottlenecks, setBottlenecks] = useState({ status: "idle", token: null, data: null });
  const [refreshBottlenecks, setRefreshBottlenecks] = useState(0);
  // Avoid grouping and sorting the entire workspace while insights are collapsed.
  // useMemo retains the snapshot until tasks change and expanded views need it.
  const snapshot = useMemo(() => expanded ? getProductivityInsights(tasks) : null, [expanded, tasks]);
  const maxCategory = snapshot ? Math.max(1, ...snapshot.categories.map(category => category.total)) : 1;
  const plan = useMemo(() => expanded ? getPlanningAnalytics(tasks) : null, [expanded, tasks]);
  const maxDue = plan ? Math.max(1, ...plan.week.map(day => day.count)) : 1;
  const maxPriority = plan ? Math.max(1, ...Object.values(plan.priority)) : 1;

  useEffect(() => {
    if (!expanded || !token) return;
    const controller = new AbortController();
    setBottlenecks({ status: "loading", token, data: null });
    fetchForSession(`${API}/api/analytics/bottlenecks`, {
      headers: { Authorization: `Bearer ${token}` }, signal: controller.signal
    }).then(async response => {
      if (response.status === 401) { unauthorizedRef.current?.(token); return null; }
      if (!response.ok) throw new Error("Could not load bottleneck recommendations.");
      return response.json();
    }).then(data => {
      if (controller.signal.aborted || data === null) return;
      if (data.analysis !== "rules" || data.timeZone !== "UTC" ||
          !data.metrics || !Number.isSafeInteger(data.metrics.blockedTasks) ||
          !Array.isArray(data.recommendations) || data.recommendations.length > 4 ||
          data.recommendations.some(item =>
            typeof item.id !== "string" || typeof item.title !== "string" ||
            typeof item.detail !== "string" ||
            (item.taskId != null && !Number.isSafeInteger(item.taskId)))) {
        throw new Error("Bottleneck analysis response was invalid.");
      }
      setBottlenecks({ status: "ready", token, data });
    }).catch(error => {
      if (!controller.signal.aborted) setBottlenecks({
        status: "error", token, data: null,
        message: error.message || "Could not load bottleneck recommendations."
      });
    });
    return () => controller.abort();
  }, [expanded, token, refreshBottlenecks, tasks]);

  const coach = bottlenecks.token === token && bottlenecks.status === "ready" ? bottlenecks.data : null;

  const historyData = history.token === token && history.status === "ready" ? history.data : null;
  const weekdays = new Intl.DateTimeFormat("vi", { weekday: "short", timeZone: "UTC" });
  const weekday = day => language === "vi"
    ? weekdays.format(new Date(day.date + "T12:00:00Z")) : day.label;
  const historyMax = historyData ? Math.max(1, ...historyData.days.map(day => day.completed)) : 1;


  return (
    <section className="productivity-insights" aria-label={t("Productivity insights")}>
      <header className="insights-heading">
        <div>
          <span className="section-kicker">{t("YOUR WORKLOAD")}</span>
          <h2>{t("Productivity insights")}</h2>
          <p>{t("Charts and planning suggestions from your current task snapshot.")}</p>
        </div>
        <button type="button" aria-expanded={expanded} aria-controls="insights-content"
          onClick={() => setExpanded(value => !value)}>
          {expanded ? t("Hide insights") : t("Show insights")}
        </button>
      </header>
      {expanded && <div id="insights-content" className="insights-content">
        <div className="insights-summary" aria-label={t("Current task totals")}>
          <div><strong>{snapshot.total}</strong><span>{t("Total tasks")}</span></div>
          <div><strong>{snapshot.active}</strong><span>{t("Active")}</span></div>
          <div><strong>{snapshot.completed}</strong><span>{t("Completed")}</span></div>
          <div><strong>{snapshot.completionRate}%</strong><span>{t("Completed share")}</span></div>
        </div>
        <section className="insights-history" aria-label={t("Completion history")}>
          <header>
            <div><h3>{t("Completion history · last 30 days")}</h3>
              <p className="insights-note">{t("Recorded completion events by UTC date (not unique tasks). Reopened tasks may be completed again.")}</p>
            </div>
            <button type="button" onClick={refreshHistory}
              disabled={history.status === "loading" && history.token === token}>{t("Refresh trend")}</button>
          </header>
          {history.token !== token || history.status === "loading" || history.status === "idle"
            ? <p role="status">{t("Loading recorded completion history…")}</p>
            : history.status === "error"
              ? <p role="alert">{t(history.message)} <button type="button" onClick={refreshHistory}>{t("Retry")}</button></p>
              : historyData && <>
                <p className="insights-history-total">
                  <strong>{historyData.totalCompletions}</strong> {t("completion events")} · {historyData.totalReopenings} {t("reopenings")}
                </p>
                <div className="insights-history-scroll" role="region" tabIndex={0}
                  aria-label={t("Scrollable 30-day completion chart")}>
                  <div className="insights-history-bars" role="img"
                    aria-label={historyData.days.map(day => `${day.date}: ${day.completed} ${t("completions")}`).join("; ")}>
                    {historyData.days.map((day, index) => <div key={day.date} className="insights-history-bar"
                      title={`${day.date}: ${day.completed} ${t("completion events")}, ${day.reopened} ${t("reopenings")}`}>
                      <span className="insights-history-column">
                        <span style={{ height: (day.completed / historyMax * 100) + "%" }} />
                      </span>
                      <span className="insights-history-date">{index % 5 === 0 || index === 29 ? day.date.slice(5) : ""}</span>
                    </div>)}
                  </div>
                </div>
                <p className="insights-note">{t("History begins when TaskFlow started recording activity. Earlier completions cannot be reconstructed from current task status.")}</p>
              </>}
        </section>
        <div className="insights-charts" aria-label={t("Workload charts")}>
          <section aria-label={t("Tasks due in the next seven days")}>
            <h3>{t("Upcoming deadlines")}</h3>
            <p className="insights-note">{t("Active tasks due each day, not historical completions.")}</p>
            <div className="insights-week-chart" role="img"
              aria-label={plan.week.map(day => `${weekday(day)}: ${day.count} ${t("due")}`).join("; ")}>
              {plan.week.map(day => (
                <div key={day.date} className="insights-week-column">
                  <span className="insights-week-count">{day.count}</span>
                  <div className="insights-week-track">
                    <span style={{ height: (day.count / maxDue * 100) + "%" }} />
                  </div>
                  <span>{weekday(day)}</span>
                </div>
              ))}
            </div>
          </section>
          <section aria-label={t("Active task priorities")}>
            <h3>{t("Active workload by priority")}</h3>
            <p className="insights-note">{t("A distribution of unfinished tasks.")}</p>
            <ul className="insights-priorities">
              {Object.entries(plan.priority).map(([label, count]) => (
                <li key={t(label)}>
                  <div><span>{t(label)}</span><strong>{count}</strong></div>
                  <div className="insights-bar-track" aria-hidden="true">
                    <span style={{ width: (count / maxPriority * 100) + "%" }} />
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </div>
        <section className="insights-coach" aria-label={t("Bottleneck coach")}>
          <header>
            <div>
              <h3>{t("Bottleneck coach")}</h3>
              <p className="insights-note">{t("Dependency-aware priorities using recorded task activity and deadlines.")}</p>
            </div>
            <button type="button" disabled={bottlenecks.token === token && bottlenecks.status === "loading"}
              onClick={() => setRefreshBottlenecks(count => count + 1)}>{t("Analyze again")}</button>
          </header>
          {bottlenecks.token !== token || bottlenecks.status === "loading" || bottlenecks.status === "idle"
            ? <p role="status">{t("Checking dependencies and recent activity…")}</p>
            : bottlenecks.status === "error"
              ? <p role="alert">{t(bottlenecks.message)} <button type="button"
                  onClick={() => setRefreshBottlenecks(count => count + 1)}>{t("Retry analysis")}</button></p>
              : coach && <>
                <div className="insights-coach-metrics" role="group" aria-label={t("Bottleneck metrics")}>
                  <div><strong>{coach.metrics.blockedTasks}</strong><span>{t("Blocked tasks")}</span></div>
                  <div><strong>{coach.metrics.overdueReadyTasks}</strong><span>{t("Unblocked overdue")}</span></div>
                  <div><strong>{coach.metrics.completionsLast7Days}</strong><span>{t("Recorded completions · 7 days")}</span></div>
                </div>
                <ol className="insights-coach-list">
                  {coach.recommendations.map(item => <li key={item.id} className={`insights-coach-item insights-coach-${item.severity}`}>
                    <div><strong>{t(item.title)}</strong><p>{language === "vi" ? coachDetail(item, coach.metrics, t) : item.detail}</p></div>
                    {item.taskId != null && tasks.some(task => task.id === item.taskId) && (
                      <button type="button" onClick={() => onOpenTask?.(item.taskId)}
                        aria-label={t("Open task for {title}", { title: t(item.title) })}>{t("Open task")}</button>
                    )}
                  </li>)}
                </ol>
                <p className="insights-note">{t("Explainable rule-based analysis, not an AI model. Suggestions never modify tasks automatically.")}</p>
                <AiCoachOptIn key={token} token={token} recommendations={coach.recommendations} onUnauthorized={onUnauthorized} />
              </>}
        </section>
        <section className="insights-advice" aria-label={t("Planning recommendations")}>
          <header><h3>{t("Planning recommendations")}</h3><span>{t("Rule-based · Private to this dashboard")}</span></header>
          <ul>
            {plan.recommendations.map(item => <li key={item.id}>
              <strong>{t(item.title)}</strong><p>{language === "vi" ? planningDetail(item, plan, t) : item.detail}</p>
            </li>)}
          </ul>
          <p className="insights-note">{t("These recommendations use deadlines and priorities, not AI or observed productivity history.")}</p>
        </section>
        <div className="insights-grids">
          <section aria-label={t("Tasks by category")}>
            <h3>{t("Tasks by category")}</h3>
            {snapshot.categories.length ? (
              <ul className="insights-categories">
                {snapshot.categories.map(category => (
                  <li key={t(category.name)}>
                    <div className="insights-category-label">
                      <span>{t(category.name)}</span><span>{category.total} {t("total")} · {category.active} {t("active")}</span>
                    </div>
                    <div className="insights-bar-track" aria-hidden="true">
                      <span style={{ width: (category.total / maxCategory * 100) + "%" }} />
                    </div>
                  </li>
                ))}
              </ul>
            ) : <p className="insights-empty">{t("Add a task to see the category breakdown.")}</p>}
          </section>
          <section aria-label={t("Active task schedule")}>
            <h3>{t("Active task schedule")}</h3>
            <ul className="insights-schedule">
              {DUE_STATES.map(({ key, label }) => (
                <li key={key}><span>{t(label)}</span><strong>{snapshot.due[key]}</strong></li>
              ))}
            </ul>
            <p className="insights-note">{t("Completed tasks are excluded from due-date counts.")}</p>
          </section>
        </div>
      </div>}
    </section>
  );
}

function coachDetail(item, metrics, t) {
  switch (item.id) {
    case "blocked-deadline": return "Một công việc sắp đến hạn hoặc đã quá hạn đang chờ việc khác hoàn thành. Mở công việc để xem các việc cần làm trước.";
    case "shared-prerequisite": return "Hoàn thành việc cần làm trước này để tiếp tục các công việc đang chờ.";
    case "overdue-ready": return `${metrics.overdueReadyTasks} công việc quá hạn có thể làm ngay. Hãy xem việc gấp nhất hoặc đổi hạn nếu cần.`;
    case "recent-activity": return `Có ${metrics.completionsLast7Days} lượt hoàn thành trong 7 ngày qua và ${metrics.completionsPrevious7Days} lượt trong 7 ngày trước đó (UTC). Hãy xem lại hạn chót và các công việc bị chặn.`;
    case "busy-week": return `${metrics.dueWithin7Days} công việc đến hạn trong 7 ngày tới (UTC). Hãy cân nhắc phân bổ lại những việc có thể dời lịch.`;
    default: return t(item.detail);
  }
}

function planningDetail(item, plan, t) {
  switch (item.id) {
    case "high-overdue": return `${plan.overdueHigh} công việc ưu tiên cao đã quá hạn. Hãy xem lại trước hoặc chọn hạn mới phù hợp.`;
    case "busy-week": return `${plan.dueSoon} công việc đến hạn trong 7 ngày tới. Hãy cân nhắc dời những việc ít cấp thiết.`;
    case "unscheduled": return `${plan.unscheduled} công việc chưa có hạn. Hãy đặt hạn cho những việc bạn định làm sớm.`;
    case "overdue": return `${plan.overdue} công việc đã quá hạn. Hãy chọn việc cần hoàn thành, đổi hạn hoặc bỏ khỏi kế hoạch.`;
    default: return t(item.detail);
  }
}
