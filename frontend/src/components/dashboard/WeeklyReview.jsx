import { useLanguage } from "../../i18n/Language.jsx";
import { useEffect, useRef, useState } from "react";
import { fetchForSession } from "../../utils/browserSession.js";
import { formatCooldown } from "../../hooks/useAiCooldown.js";

const API = import.meta.env.VITE_API_URL || "http://localhost:5143";
const endpoint = API + "/api/analytics/weekly-review";
const counts = ["completions", "previousCompletions", "reopenings", "activeDays", "blocked", "overdue", "dueNextSevenDays"];
function validSummary(summary) {
  return summary && counts.every(key => Number.isSafeInteger(summary[key]) && summary[key] >= 0) &&
    summary.activeDays <= 7 && /^\d{4}-\d{2}-\d{2}$/.test(summary.startDate) &&
    /^\d{4}-\d{2}-\d{2}$/.test(summary.endDate) && typeof summary.focus === "string" &&
    Array.isArray(summary.recentCompletions) && summary.recentCompletions.length <= 5 &&
    summary.recentCompletions.every(item => item && typeof item.title === "string");
}

export default function WeeklyReview({ token, onUnauthorized, aiCooldown }) {
  const { t } = useLanguage();
  const [review, setReview] = useState(null);
  const [consent, setConsent] = useState(false);
  const [focus, setFocus] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const active = useRef(null);

  useEffect(() => () => active.current?.abort(), []);

  async function load(generate = false) {
    if (active.current || (generate && (!consent || !review?.aiAvailable || aiCooldown.remainingSeconds > 0))) return;
    const controller = new AbortController();
    active.current = controller;
    setPending(true);
    setError("");
    try {
      const response = await fetchForSession(endpoint + (generate ? "/focus" : ""), {
        method: generate ? "POST" : "GET",
        headers: { Authorization: "Bearer " + token, ...(generate && { "Content-Type": "application/json" }) },
        body: generate ? JSON.stringify({ consent: true }) : undefined,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (response.status === 401) { onUnauthorized(token); return; }
      if (generate && response.status === 429) aiCooldown.onRateLimited(response);
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (!validSummary(data.summary) || (generate && (typeof data.focus !== "string" ||
        !data.focus.trim() || data.focus.length > 1500))) throw new Error();
      setReview({ summary: data.summary, aiAvailable: generate || data.aiAvailable === true });
      setFocus(generate ? data.focus : "");
    } catch {
      if (!controller.signal.aborted) setError(generate ? "Could not generate an AI suggestion. Your recap is still available." : "Could not load your weekly review.");
    } finally {
      if (active.current === controller) {
        active.current = null;
        setPending(false);
      }
    }
  }

  const summary = review?.summary;
  return <details className="insights-ai weekly-review" onToggle={event => {
    if (event.currentTarget.open && !review) void load();
  }}>
    <summary>{t("Weekly review")}</summary>
    {pending && <p role="status">{summary ? "Updating weekly review…" : "Loading weekly review…"}</p>}
    {error && <p role="alert">{error}</p>}
    {!summary && error && <button type="button" onClick={() => void load()}>Retry weekly review</button>}
    {summary && <>
      <p>{summary.startDate} to {summary.endDate} · UTC</p>
      <dl className="weekly-review-counts">
        <div><dt>{t("Completions")}</dt><dd>{summary.completions}</dd></div>
        <div><dt>{t("Previous 7 days")}</dt><dd>{summary.previousCompletions}</dd></div>
        <div><dt>{t("Days with completions")}</dt><dd>{summary.activeDays}</dd></div>
        <div><dt>{t("Reopenings")}</dt><dd>{summary.reopenings}</dd></div>
        <div><dt>{t("Currently blocked")}</dt><dd>{summary.blocked}</dd></div>
        <div><dt>{t("Currently overdue")}</dt><dd>{summary.overdue}</dd></div>
        <div><dt>{t("Due in the next 7 days")}</dt><dd>{summary.dueNextSevenDays}</dd></div>
      </dl>
      {summary.recentCompletions.length > 0 && <>
        <h4>{t("Recently completed tasks")}</h4>
        <ul>{summary.recentCompletions.map((item, index) => <li key={index}>{item.title}</li>)}</ul>
      </>}
      <small>Counts use recorded events, including today so far.</small>
      <p><strong>{t("Suggested focus")}</strong> · {t(summary.focus)}</p>
      {review.aiAvailable && <>
        <label className="insights-ai-consent">
          <input type="checkbox" checked={consent} disabled={pending} onChange={event => {
            setConsent(event.target.checked);
            if (!event.target.checked) { setFocus(""); setError(""); }
          }} />
          <span>{t("Share these aggregate counts with OpenAI for one weekly focus suggestion.")}</span>
        </label>
        <button type="button" disabled={!consent || pending || aiCooldown.remainingSeconds > 0}
          onClick={() => void load(true)}>{t("Generate AI focus")}</button>
        {aiCooldown.remainingSeconds > 0 && <p role="status">AI cooldown · {formatCooldown(aiCooldown.remainingSeconds)}</p>}
        {focus && <p role="status"><strong>{t("AI suggestion")}</strong> · {focus}</p>}
      </>}
    </>}
  </details>;
}
