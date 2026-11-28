import { useLanguage } from "../../i18n/Language.jsx";
import { useRef, useState } from "react";
import { findUpcomingDeadlineCluster, formatDateForInput } from "../../utils/taskUtils.js";
import AiCopilot from "./AiCopilot.jsx";
import AiSmartScheduler from "./AiSmartScheduler.jsx";
import AiDailyPlanner from "./AiDailyPlanner.jsx";
import AiTaskPlanner from "./AiTaskPlanner.jsx";

const TOOLS = [
  { id: "copilot", symbol: "✦", title: "Ask Copilot", subtitle: "Chat about your workspace" },
  { id: "breakdown", symbol: "✧", title: "Break down a goal", subtitle: "Turn an idea into tasks" },
  { id: "daily", symbol: "◷", title: "Plan my day", subtitle: "Pick what matters next" },
  { id: "schedule", symbol: "▦", title: "Smart schedule", subtitle: "Preview your week" }
];

function workloadSuggestion({ overdueCount, dueTodayCount }, tasks, language) {
  if (overdueCount > 0) return {
    label: language === "vi" ? `${overdueCount} công việc quá hạn` : overdueCount === 1 ? "1 overdue task" : `${overdueCount} overdue tasks`,
    prompt: language === "vi" ? "Giúp tôi sắp xếp các công việc quá hạn. Tôi nên làm việc nào trước?" : "Help me triage my overdue tasks. What should I tackle first?",
  };
  if (dueTodayCount >= 3) return {
    label: language === "vi" ? `${dueTodayCount} công việc đến hạn hôm nay` : `${dueTodayCount} tasks due today`,
    prompt: language === "vi" ? "Giúp tôi ưu tiên các việc đến hạn hôm nay. Tôi nên làm việc nào trước?" : "Help me prioritize the tasks due today. What should I tackle first?",
  };
  const cluster = findUpcomingDeadlineCluster(tasks);
  if (!cluster) return null;
  const day = cluster.date.toLocaleDateString(language === "vi" ? "vi" : undefined, { weekday: "short", month: "short", day: "numeric" });
  return {
    label: language === "vi" ? `${cluster.count} công việc đến hạn ${day}` : `${cluster.count} tasks due ${day}`,
    prompt: language === "vi" ? `Giúp tôi chuẩn bị cho các việc đến hạn ngày ${formatDateForInput(cluster.date)}. Việc nào có thể bắt đầu sớm?` : `Help me plan ahead for the tasks due on ${formatDateForInput(cluster.date)}. What can I start earlier?`,
  };
}

// Keep all four workflows mounted while switching tools, so a user can
// inspect another capability without losing a generated preview or edits.
// Inactive tools remain hidden and do not automatically call OpenAI.
export default function AiToolHub({
  token, tasks, projects, onUnauthorized, onOpenTask, onTasksCreated,
  onViewCreatedTasks, aiCooldown, workload, tasksReady
}) {
  const { t, language } = useLanguage();
  const [selected, setSelected] = useState(null);
  const [dismissed, setDismissed] = useState(false);
  const [promptRequest, setPromptRequest] = useState(null);
  const copilotButton = useRef(null);
  const nudge = !selected && !dismissed && workload ? workloadSuggestion(workload, tasks, language) : null;
  const activeTool = TOOLS.find(tool => tool.id === selected);

  return <section className="ai-tool-hub" aria-label="TaskFlow AI">
    <header className="ai-hub-heading">
      <div className="ai-hub-symbol" aria-hidden="true">✦</div>
      <div className="ai-hub-title">
        <h2>TaskFlow AI</h2>
        <p>{t("What would you like help with?")}</p>
      </div>
      {selected && <button type="button" className="ai-hub-dismiss"
        onClick={() => setSelected(null)}>{t("Close")}</button>}
    </header>
    {nudge && <div className="ai-hub-nudge" role="group" aria-label={t("Workload suggestion")}>
      <strong>{nudge.label}</strong>
      <button type="button" className="ai-hub-nudge-action" onClick={() => {
        setPromptRequest({ text: nudge.prompt });
        setSelected("copilot");
        copilotButton.current?.focus();
      }}>{t("Draft a plan with Copilot")}</button>
      <button type="button" aria-label={t("Dismiss workload suggestion")} className="ai-hub-nudge-dismiss" onClick={() => {
        setDismissed(true);
        copilotButton.current?.focus();
      }}>×</button>
    </div>}
    <nav className="ai-hub-choices" aria-label={t("AI tools")}>
      {TOOLS.map(tool => <button key={tool.id} type="button"
        ref={tool.id === "copilot" ? copilotButton : undefined} className="ai-hub-choice" aria-pressed={selected === tool.id}
        aria-controls={"ai-hub-panel-" + tool.id}
        onClick={() => setSelected(current => current === tool.id ? null : tool.id)}>
        <span className="ai-hub-choice-symbol" aria-hidden="true">{tool.symbol}</span>
        <span className="ai-hub-choice-name">{t(tool.title)}</span>
        <span className="ai-hub-choice-description">{t(tool.subtitle)}</span>
      </button>)}
    </nav>
    {activeTool && selected !== "copilot" && <div className="ai-hub-current-title">
      <strong>{t(activeTool.title)}</strong>
      <span>{t(activeTool.subtitle)}</span>
    </div>}
    <div id="ai-hub-panel-copilot" className="ai-hub-panel" hidden={selected !== "copilot"}>
      <AiCopilot token={token} tasks={tasks} active={selected === "copilot"} onUnauthorized={onUnauthorized} aiCooldown={aiCooldown} onApplied={onTasksCreated} promptRequest={promptRequest} />
    </div>
    <div id="ai-hub-panel-breakdown" className="ai-hub-panel" hidden={selected !== "breakdown"}>
      <AiTaskPlanner token={token} projects={projects} onUnauthorized={onUnauthorized}
        onTasksCreated={onTasksCreated} onViewCreatedTasks={onViewCreatedTasks}
        aiCooldown={aiCooldown} embedded active={selected === "breakdown"} />
    </div>
    <div id="ai-hub-panel-daily" className="ai-hub-panel" hidden={selected !== "daily"}>
      <AiDailyPlanner token={token} tasks={tasks} tasksReady={tasksReady} onUnauthorized={onUnauthorized}
        onOpenTask={onOpenTask} aiCooldown={aiCooldown}
        embedded active={selected === "daily"} />
    </div>
    <div id="ai-hub-panel-schedule" className="ai-hub-panel" hidden={selected !== "schedule"}>
      <AiSmartScheduler token={token} tasks={tasks} onUnauthorized={onUnauthorized}
        onOpenTask={onOpenTask} aiCooldown={aiCooldown}
        embedded active={selected === "schedule"} />
    </div>
  </section>;
}
