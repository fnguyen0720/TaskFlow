import { useLanguage } from "../../i18n/Language.jsx";
import CopilotMemory from "./CopilotMemory.jsx";
import CopilotBatchReceipt from "./CopilotBatchReceipt.jsx";
import CopilotApproval from "./CopilotApproval.jsx";
import { fetchForSession } from "../../utils/browserSession.js";
import { useEffect, useRef, useState } from "react";
import { formatCooldown } from "../../hooks/useAiCooldown.js";

// Deliberately limited Markdown: React escapes every text node. No HTML, URLs,
// image loading, or third-party renderer; unsupported syntax stays literal.
function inline(text) {
  return text.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`|\*[^*\n]+\*)/g).map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4)
      return <strong key={index}>{part.slice(2, -2)}</strong>;
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2)
      return <code key={index}>{part.slice(1, -1)}</code>;
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2)
      return <em key={index}>{part.slice(1, -1)}</em>;
    return part;
  });
}
function CopilotMarkdown({ text }) {
  const blocks = [];
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    const bullet = line.match(/^\s*[-*+]\s+(.+)$/);
    const numbered = line.match(/^\s*\d+[.)]\s+(.+)$/);
    const kind = bullet ? "ul" : numbered ? "ol" : "p";
    const value = bullet?.[1] ?? numbered?.[1] ?? line;
    if (!value.trim()) { blocks.push({ kind: "break", lines: [] }); continue; }
    const last = blocks[blocks.length - 1];
    if (last?.kind === kind && kind !== "p") last.lines.push(value);
    else blocks.push({ kind, lines: [value] });
  }
  return <div className="copilot-markdown">{blocks.map(({kind, lines}, index) => {
    if (kind === "break") return null;
    if (kind === "p") return <p key={index}>{inline(lines[0])}</p>;
    const List = kind;
    return <List key={index}>{lines.map((line, i) => <li key={i}>{inline(line)}</li>)}</List>;
  })}</div>;
}

const workspaceCounts = [
  ["open", "open"], ["overdue", "overdue"], ["dueToday", "due today"],
  ["dueNextSevenDays", "due in the 7 days after today"], ["highPriority", "high priority"],
  ["blocked", "blocked"], ["unscheduled", "unscheduled"],
];

function WorkspaceSnapshot({ workspace }) {
  const { t } = useLanguage();
  return <details className="copilot-privacy copilot-workspace">
    <summary>{t("Workspace snapshot · UTC")}</summary>
    <ul>{workspaceCounts.map(([key, label]) => <li key={key}><strong>{workspace[key]}</strong> {t(label)}</li>)}</ul>
  </details>;
}

const API = import.meta.env.VITE_API_URL || "http://localhost:5143";

export default function AiCopilot({ token, tasks, active, onUnauthorized, aiCooldown, onApplied, promptRequest }) {
  const { t, language } = useLanguage();
  const [availability, setAvailability] = useState("idle");
  const [consent, setConsent] = useState(false);
  const [messages, setMessages] = useState([]);
  const [workspace, setWorkspace] = useState(null);
  const [batch, setBatch] = useState(null);
  const [chatReceipt, setChatReceipt] = useState({ generation: 0, receipt: null });
  const [action, setAction] = useState(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef(null);
  const transcript = useRef(null);
  const composer = useRef(null);
  const consumedPrompt = useRef(null);
  const [pending, setPending] = useState("");
  const unauthorized = useRef(onUnauthorized);
  unauthorized.current = onUnauthorized;
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    setAvailability("loading");
    fetchForSession(API + "/api/ai/plans/capabilities", { headers: { Authorization: "Bearer " + token }, signal: controller.signal })
      .then(async response => {
        if (controller.signal.aborted) return null;
        if (response.status === 401) { unauthorized.current?.(token); return null; }
        if (!response.ok) throw new Error();
        return response.json();
      }).then(data => { if (!controller.signal.aborted && data) setAvailability(data.available ? "ready" : "disabled"); })
      .catch(() => { if (!controller.signal.aborted) setAvailability("error"); });
    return () => controller.abort();
  }, [active, token]);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (active && transcript.current) transcript.current.scrollTop = transcript.current.scrollHeight;
  }, [active, availability, messages, pending, busy]);
  useEffect(() => {
    if (!active || availability !== "ready" || !promptRequest || consumedPrompt.current === promptRequest) return;
    consumedPrompt.current = promptRequest;
    setDraft(current => current || promptRequest.text);
    composer.current?.focus();
  }, [active, availability, promptRequest]);

  const open = tasks.filter(task => !task.completed);
  const prompts = open.length ? ["What should I work on next?", "Help me prioritize my deadlines.", "Is my workload manageable?"] : ["Help me plan a productive day.", "How can I build a consistent routine?"];
  const allowed = consent && availability === "ready" && !busy && aiCooldown.remainingSeconds === 0;
  async function send(event) {
    event.preventDefault();
    const text = draft.trim();
    if (!allowed || !text || text.length > 600 || request.current) return;
    const outgoing = [...messages.slice(-8), { role: "user", text }];
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setPending(text);
    setError("");
    try {
      const response = await fetchForSession(API + "/api/ai/copilot", {
        method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ consent: true, messages: outgoing, ...(language === "vi" && { locale: language }) }), signal: controller.signal
      });
      if (controller.signal.aborted) return;
      if (response.status === 401) { unauthorized.current?.(token); return; }
      if (response.status === 429) { aiCooldown.onRateLimited(response); throw new Error("AI requests are temporarily limited. Your draft is preserved."); }
      if (!response.ok) throw new Error("Copilot is temporarily unavailable. Your draft is preserved.");
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (typeof data.reply !== "string" || !data.reply.trim() || data.reply.length > 1600) throw new Error("Invalid Copilot reply. Please try again.");
      setMessages(previous => [...previous, { role: "user", text }, { role: "assistant", text: data.reply }].slice(-40));
      const snapshot = data.workspace;
      setWorkspace(snapshot && workspaceCounts.every(([key]) => Number.isSafeInteger(snapshot[key]) && snapshot[key] >= 0)
        ? snapshot : null);
      const proposedBatch = data.batch;
      setBatch(proposedBatch && typeof proposedBatch.token === "string" &&
        Array.isArray(proposedBatch.changes) && proposedBatch.changes.length >= 2 && proposedBatch.changes.length <= 3 &&
        proposedBatch.changes.every(change => change && ["priority", "reschedule"].includes(change.kind))
        ? proposedBatch : null);
      const proposal = data.action;
      setAction(proposal && typeof proposal.token === "string" &&
        ["create", "priority", "reschedule"].includes(proposal.kind) ? proposal : null);
      setDraft("");
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure.message || "Copilot unavailable.");
    } finally {
      if (request.current === controller) { request.current = null; setBusy(false); setPending(""); }
    }
  }
  function clear() {
    setChatReceipt(current => ({ generation: current.generation + 1, receipt: null }));
    request.current?.abort(); request.current = null;
    setBusy(false); setPending(""); setMessages([]); setWorkspace(null); setBatch(null); setAction(null); setDraft(""); setError(""); setConsent(false);
  }
  if (!active) return null;
  return <section className="copilot" aria-label={t("AI Productivity Copilot")}>
    <header className="copilot-header"><div><h3><span aria-hidden="true">✦ </span>TaskFlow Copilot</h3><p>{t("Plan and review task changes")}</p></div>
      <button type="button" onClick={clear}>{t("Clear chat")}</button></header>
    {availability === "loading" && <p role="status">{t("Checking AI availability…")}</p>}
    {availability === "disabled" && <p role="status">{t("Copilot is not configured.")}</p>}
    {availability === "error" && <p role="alert">{t("Copilot unavailable. Reopen to retry.")}</p>}
    {availability === "ready" && <>
      <label className="copilot-consent"><input type="checkbox" checked={consent} onChange={e => e.target.checked ? setConsent(true) : clear()} />
        <span>{t("I agree to send my chat, workspace counts, any saved Copilot preferences, and up to 15 unfinished task titles, priorities and due dates to OpenAI.")}</span></label>
      <details className="copilot-privacy"><summary>Privacy &amp; context</summary><p>Workspace counts cover all unfinished tasks. Task notes and account details are excluded from automatic context. Up to four recent exchanges are sent with each question. Clear chat revokes consent for this visit. Manage saved preferences under Copilot memory.</p></details>
      <CopilotMemory token={token} onUnauthorized={onUnauthorized} />
      <div className="copilot-prompts" aria-label={t("Suggested questions")}>{prompts.map(prompt => <button key={prompt} type="button" disabled={busy} onClick={() => { setDraft(t(prompt)); composer.current?.focus(); }}>{t(prompt)}</button>)}</div>
      <div ref={transcript} className="copilot-transcript" role="log" aria-label={t("Copilot conversation")} aria-live="polite" tabIndex={0}>
        {messages.length === 0 && !pending && <p className="copilot-empty">{t("What would you like to accomplish today?")}</p>}
        {messages.map((message, index) => <div key={index} className={"copilot-turn " + message.role}>
          <strong>{message.role === "user" ? t("You") : "✦ Copilot"}</strong>
          {message.role === "assistant" ? <CopilotMarkdown text={message.text} /> : <p>{message.text}</p>}
        </div>)}
        {pending && <div className="copilot-turn user"><strong>{t("You")}</strong><p>{pending}</p></div>}
        {busy && <p role="status">✦ Thinking…</p>}
      </div>
      {consent && workspace && <WorkspaceSnapshot workspace={workspace} />}
      {consent && (batch || action) && <CopilotApproval key={batch?.token ?? action.token} action={action} batch={batch} token={token}
        onUnauthorized={onUnauthorized} onApplied={onApplied}
        onBatchApplied={receipt => setChatReceipt(current => current.generation === chatReceipt.generation
          ? { ...current, receipt } : current)} onDismiss={() => { setBatch(null); setAction(null); }} disabled={busy} />}
      {chatReceipt.receipt && <CopilotBatchReceipt key={chatReceipt.receipt.undoToken}
        receipt={chatReceipt.receipt} token={token} onUnauthorized={onUnauthorized} onUndone={onApplied} />}
      <form onSubmit={send} className="copilot-form">
        <label className="copilot-sr-only" htmlFor="copilot-question">{t("Ask a question")}</label>
        <textarea ref={composer} id="copilot-question" value={draft} onChange={e => setDraft(e.target.value)}
          onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
            e.preventDefault(); if (allowed && draft.trim()) void send(e);
          } }} maxLength={600} disabled={busy} rows={2} placeholder={t("Message Copilot…")} />
        <button className="copilot-send" type="submit" aria-label={t("Send question")} title={t("Send question")} disabled={!allowed || !draft.trim()}><span aria-hidden="true">↑</span></button>
      </form>
      <small className="copilot-keyboard">Enter to send · Shift+Enter for a new line</small>
      {aiCooldown.remainingSeconds > 0 && <p role="status">AI cooldown: {formatCooldown(aiCooldown.remainingSeconds)}</p>}
      {error && <p role="alert">{error}</p>}
      <small>Chat stays in this visit. Recent turns are sent with each question. Review and confirm proposals before applying changes.</small>
    </>}
  </section>;
}
