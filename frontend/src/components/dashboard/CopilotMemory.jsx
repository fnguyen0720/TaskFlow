import { useLanguage } from "../../i18n/Language.jsx";
import { useEffect, useRef, useState } from "react";
import { fetchForSession } from "../../utils/browserSession.js";

const API = import.meta.env.VITE_API_URL || "http://localhost:5143";
const URL = API + "/api/ai/copilot/memory";
const empty = { replyStyle: "", planningPreference: "", focusMinutes: "" };
const fields = [
  ["replyStyle", "Reply style", [["brief", "Brief"], ["step-by-step", "Step by step"]]],
  ["planningPreference", "Planning preference", [["deadlines", "Deadlines first"], ["priority", "High priority first"], ["quick-wins", "Small first step"]]],
  ["focusMinutes", "Focus block", [[15, "15 minutes"], [25, "25 minutes"], [45, "45 minutes"]]],
];

export default function CopilotMemory({ token, onUnauthorized }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [memory, setMemory] = useState(null);
  const [draft, setDraft] = useState(empty);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const request = useRef(null);

  useEffect(() => () => request.current?.abort(), []);

  function apply(next) {
    setMemory(next);
    setDraft(Object.fromEntries(fields.map(([key]) => [key, next?.[key] ?? ""])));
    setLoaded(true);
  }

  async function update(method) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setError("");
    setStatus("Working…");
    try {
      const response = await fetchForSession(URL, {
        method,
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        signal: controller.signal,
        body: method === "PUT" ? JSON.stringify({
          replyStyle: draft.replyStyle || null,
          planningPreference: draft.planningPreference || null,
          focusMinutes: draft.focusMinutes ? Number(draft.focusMinutes) : null,
        }) : undefined,
      });
      if (controller.signal.aborted) return;
      if (response.status === 401) { onUnauthorized?.(token); return; }
      if (!response.ok) throw new Error();
      const next = method === "DELETE" ? null : (await response.json()).memory;
      if (controller.signal.aborted) return;
      apply(next);
      setStatus(method === "PUT" ? "Preferences saved." : method === "DELETE" ? "Memory cleared." : "");
    } catch {
      if (!controller.signal.aborted) {
        setError("Could not update Copilot memory. Try again.");
        setStatus("");
      }
    } finally {
      if (request.current === controller) request.current = null;
    }
  }

  return <details className="copilot-privacy" onToggle={event => {
    const expanded = event.currentTarget.open;
    setOpen(expanded);
    if (expanded && !loaded) void update("GET");
  }}>
    <summary>{t("Copilot memory")}</summary>
    {open && <>
      <p>Save preferences for future chats. Copilot sends them to OpenAI only when you consent and send a message.</p>
      {loaded ? <form className="copilot-approval" aria-label="Copilot memory preferences"
        onSubmit={event => { event.preventDefault(); void update("PUT"); }}>
        <fieldset disabled={status === "Working…"}>
          {fields.map(([key, label, options]) => <label key={key}>{t(label)}
            <select value={draft[key]} onChange={event => setDraft({ ...draft, [key]: event.target.value })}>
              <option value="">{t("No preference")}</option>
              {options.map(([value, caption]) => <option key={value} value={value}>{t(caption)}</option>)}
            </select>
          </label>)}
          <button type="submit" disabled={!Object.values(draft).some(Boolean)}>{t("Save preferences")}</button>
          {memory && <button type="button" onClick={() => void update("DELETE")}>{t("Clear memory")}</button>}
        </fieldset>
      </form> : error && <button type="button" onClick={() => void update("GET")}>{t("Retry")}</button>}
      {status && <p role="status">{t(status)}</p>}
      {error && <p role="alert">{error}</p>}
    </>}
  </details>;
}
