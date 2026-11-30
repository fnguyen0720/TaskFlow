import { useState } from "react";
import { useLanguage } from "../../i18n/Language.jsx";

function focusStep(element) {
  element?.focus();
}

export default function DemoCopilot({ onApply, onUndo }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(null);
  const [applied, setApplied] = useState(null);
  const [notice, setNotice] = useState("");

  function ask() {
    setNotice("");
    setDraft({ title: t("Write a project update"), priority: "High" });
  }

  function apply(event) {
    event.preventDefault();
    if (!draft.title.trim() || applied) return;
    const task = onApply({ ...draft, title: draft.title.trim() });
    setApplied(task);
    setDraft(null);
    setNotice(t("Task added to the demo."));
  }

  function undo() {
    setNotice(t(onUndo(applied) ? "Demo change undone." : "This task changed after approval. Your changes were kept."));
    setApplied(null);
  }

  return <section className="ai-tool-hub" aria-label={t("Demo Copilot")}>
    <header className="ai-hub-heading">
      <div className="ai-hub-symbol" aria-hidden="true">✦</div>
      <div className="ai-hub-title">
        <h2>{t("Demo Copilot")}</h2>
        <p>{t("Try a preset Copilot proposal with sample tasks.")}</p>
      </div>
      <button className="ai-hub-dismiss" type="button" aria-expanded={open}
        aria-controls="demo-copilot-content" onClick={() => setOpen(value => !value)}>
        {t(open ? "Close" : "Try Copilot")}
      </button>
    </header>
    {open && <div id="demo-copilot-content" className="ai-hub-panel">
      {!draft && !applied &&
        <button className="ai-hub-nudge-action" type="button" ref={focusStep} onClick={ask}>
          {t("Ask: Add a high-priority project update")}
        </button>}
      {draft && <form className="copilot-approval" aria-label={t("Review demo proposal")} onSubmit={apply}>
        <strong>{t("Create task")}</strong>
        <fieldset>
          <label>{t("Task title")}
            <input ref={focusStep} value={draft.title} maxLength={100} required
              onChange={event => setDraft({ ...draft, title: event.target.value })} />
          </label>
          <label>{t("Priority")}
            <select value={draft.priority} onChange={event => setDraft({ ...draft, priority: event.target.value })}>
              {["Low", "Medium", "High"].map(value => <option key={value} value={value}>{t(value)}</option>)}
            </select>
          </label>
          <button type="submit" disabled={!draft.title.trim()}>{t("Apply to demo")}</button>
        </fieldset>
        <button type="button" onClick={() => setDraft(null)}>{t("Dismiss proposal")}</button>
      </form>}
      {notice && <p role="status">{notice}</p>}
      {applied && <button className="ai-hub-nudge-action" type="button" ref={focusStep} onClick={undo}>{t("Undo demo change")}</button>}
    </div>}
  </section>;
}
