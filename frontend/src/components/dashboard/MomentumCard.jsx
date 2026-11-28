import { useLanguage } from "../../i18n/Language.jsx";
export default function MomentumCard({ history, refreshHistory, focusMinutes }) {
  const { t, language } = useLanguage();
  const weekdays = new Intl.DateTimeFormat(language, { weekday: "short", timeZone: "UTC" });
  const days = history.status === "ready" ? history.data.days.slice(-7) : [];
  const today = days.at(-1);
  const max = Math.max(1, ...days.map(day => day.completed));
  const active = days.filter(day => day.completed > 0).length;
  const total = days.reduce((sum, day) => sum + day.completed, 0);
  const best = today && today.completed > 0 && today.completed === max;
  return <section className="momentum-panel momentum-v2" aria-label={t("Productivity momentum")}>
    <header><div><span className="section-kicker">{t("YOUR MOMENTUM")}</span><h2>{t("Small wins add up")}</h2></div>
      <span className="momentum-period">{t("Last 7 days · UTC")}</span></header>
    <div className="momentum-body">
      <div className="momentum-metrics">
        <div><span className="momentum-symbol" aria-hidden="true">✓</span><strong>{today ? today.completed : "—"}</strong><span>{t("Completions today")}</span></div>
        <div><span className="momentum-symbol" aria-hidden="true">◈</span><strong>{today ? active + "/7" : "—"}</strong><span>{t("Active days")}</span></div>
        <div><span className="momentum-symbol" aria-hidden="true">◷</span><strong>{focusMinutes} {t("min")}</strong><span>{t("Focus this visit")}</span></div>
      </div>
      <div className="momentum-week">
        {history.status === "loading" || history.status === "idle" ? <p role="status">{t("Loading recent progress…")}</p> :
          history.status === "error" ? <p>{t("Recent progress unavailable.")} <button type="button" onClick={refreshHistory}>{t("Retry progress")}</button></p> :
          <>
            <div className="momentum-chart-heading"><strong>{t("Weekly activity")}</strong><span>{total} {t("completions")}</span></div>
            <div className="momentum-chart" role="img" aria-label={days.map(day => `${day.date}: ${day.completed} ${t("completion events")}`).join("; ")}>
              {days.map((day, index) => <div className={`momentum-day ${index === 6 ? "momentum-today" : ""}`} key={day.date} title={`${day.date}: ${day.completed} ${t("completion events")}`}>
                <span>{day.completed}</span><div className="momentum-track"><span style={{height: `${day.completed / max * 100}%`}} /></div>
                <small>{weekdays.format(new Date(day.date + "T12:00:00Z"))}</small>
              </div>)}
            </div>
            {best && <p className="momentum-encouragement">✦ {t(days.filter(day => day.completed === max).length > 1 ? "Tied for your busiest day this week." : "Your busiest day this week!")}</p>}
          </>}
      </div>
    </div>
    <p className="momentum-note">{t("Recorded completion events, including repeat completions. Rest days are welcome.")}</p>
  </section>;
}
