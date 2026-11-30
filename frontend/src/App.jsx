import OfflineWorkspace from "./components/offline/OfflineWorkspace.jsx";
import { OFFLINE_KEY, clearOfflineAccess, enableOfflineAccess, hasOfflineAccess, readOfflineTasks } from "./utils/offlineTasks.js";
import { useLanguage, LanguageSelect } from "./i18n/Language.jsx";
import { useCallback, useEffect, useState } from "react";
import AccountRecovery, { isResetLink } from "./components/auth/AccountRecovery.jsx";
import DemoWorkspace from "./components/demo/DemoWorkspace.jsx";
import EmailVerificationNotice from "./components/auth/EmailVerificationNotice.jsx";
import { getTaskStats, getTaskViews, selectTasks } from "./utils/taskUtils.js";
import DashboardHeader from "./components/dashboard/DashboardHeader.jsx";
import ViewPreferencesDialog from "./components/dashboard/ViewPreferencesDialog.jsx";
import MobileBottomNav from "./components/dashboard/MobileBottomNav.jsx";
import CommandPalette from "./components/dashboard/CommandPalette.jsx";
import DashboardOverview from "./components/dashboard/DashboardOverview.jsx";
import ProductivityInsights from "./components/dashboard/ProductivityInsights.jsx";
import WeeklyReview from "./components/dashboard/WeeklyReview.jsx";
import AiToolHub from "./components/dashboard/AiToolHub.jsx";
import { useCompletionHistory } from "./hooks/useCompletionHistory.js";
import MomentumCard from "./components/dashboard/MomentumCard.jsx";
import ProgressionCard from "./components/dashboard/ProgressionCard.jsx";
import DailyFocus from "./components/dashboard/DailyFocus.jsx";
import TaskDetails from "./components/tasks/TaskDetails.jsx";
import TaskPanel from "./components/tasks/TaskPanel.jsx";
import FocusMode from "./components/tasks/FocusMode.jsx";
import ProjectShelf from "./components/dashboard/ProjectShelf.jsx";
import { useProjects } from "./hooks/useProjects.js";
import { useAuth } from "./hooks/useAuth.js";
import { useAccountIdentity } from "./hooks/useAccountIdentity.js";
import { useViewPreferences } from "./hooks/useViewPreferences.js";
import { useNotification } from "./hooks/useNotification.js";
import { useTasks } from "./hooks/useTasks.js";
import { useAiCooldown } from "./hooks/useAiCooldown.js";
import { useNotificationCenter } from "./hooks/useNotificationCenter.js";
import { useNotificationPreferences } from "./hooks/useNotificationPreferences.js";
import { applyNotificationPreferences } from "./utils/notificationPreferences.js";
import { buildNotifications } from "./utils/notificationCenter.js";
import { remindersDue } from "./utils/reminders.js";

function LiveApp({ onDemo }) {
  const { t } = useLanguage();
  const [recoveryScreen, setRecoveryScreen] = useState(isResetLink);
  const [detailId, setDetailId] = useState(null);
  const [focusId, setFocusId] = useState(null);
  const [focusMinutes, setFocusMinutes] = useState(0);
  const [detailDirty, setDetailDirty] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [quickCreateSignal, setQuickCreateSignal] = useState(0);
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [showMoreInsights, setShowMoreInsights] = useState(false);
  const [view, setView] = useState("all");
  const [selectedProject, setSelectedProject] = useState("all");
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [sort, setSort] = useState("default");
  const [createdTaskIds, setCreatedTaskIds] = useState(null);

  const {
    token, authMode, authEmail, setAuthEmail, authPassword, setAuthPassword,
    rememberMe, setRememberMe, retrySession, retryLogout,
    authLoading, authError, sessionNotice, logout: clearAuth, handleAuth, switchAuthMode,
  } = useAuth();
  const [online, setOnline] = useState(() => navigator.onLine);
  const [offlineEnabled, setOfflineEnabled] = useState(false);
  const [offlineError, setOfflineError] = useState(false);
  useEffect(() => {
    const syncConnection = () => setOnline(navigator.onLine);
    const syncPreference = event => {
      if (!event || event.key === OFFLINE_KEY || event.key === null) setOfflineEnabled(hasOfflineAccess(token));
    };
    syncPreference();
    window.addEventListener("online", syncConnection);
    window.addEventListener("offline", syncConnection);
    window.addEventListener("storage", syncPreference);
    return () => {
      window.removeEventListener("online", syncConnection);
      window.removeEventListener("offline", syncConnection);
      window.removeEventListener("storage", syncPreference);
    };
  }, [token]);

  const handleUnauthorized = (requestToken) => clearAuth("expired", requestToken);
  const aiCooldown = useAiCooldown(token);
  const { notification, setNotification, showNotification } = useNotification();
  const accountIdentity = useAccountIdentity({ token, onUnauthorized: handleUnauthorized });
  const viewPreferences = useViewPreferences({ token, accountIdentity });
  const notificationCenter = useNotificationCenter({ token, onUnauthorized: handleUnauthorized });
  const notificationSettings = useNotificationPreferences({ token, onUnauthorized: handleUnauthorized });
  const {
    tasks, setTasks, loading, readStatus, error, setError, newTask, setNewTask,
    newPriority, setNewPriority, newCategory, setNewCategory, newDueDate, setNewDueDate,
    newRecurrence, setNewRecurrence, newReminder, setNewReminder,
    editingId, setEditingId, editingError, setEditingError, editVersion, setEditVersion,
    reloadLatestTask, editTitle, setEditTitle, editPriority, setEditPriority,
    editCategory, setEditCategory, editDueDate, setEditDueDate,
    editRecurrence, setEditRecurrence, editReminder, setEditReminder, loadingTask,
    addingTask, pendingDeletes, pendingDeleteIds, retryFetchTasks,
    toggleTask, deleteTask, undoDelete, startEditing, editTask, addTask, saveDetails, rescheduleTask, undoMove, undoableMove, dismissMove,
  } = useTasks({ token, onUnauthorized: handleUnauthorized, showNotification });

  const projects = useProjects({ token, onUnauthorized: handleUnauthorized, showNotification, setTasks });

  useEffect(() => {
    if (!token || viewPreferences.status !== "ready") return;
    setView(viewPreferences.preferences.landingView);
  }, [token, viewPreferences.status]);

  useEffect(() => {
    if (!token || recoveryScreen || detailId != null) return;
    const onShortcut = event => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCommandOpen(true);
      }
    };
    window.addEventListener("keydown", onShortcut);
    return () => window.removeEventListener("keydown", onShortcut);
  }, [token, recoveryScreen, detailId]);

  useEffect(() => {
    if (!token || recoveryScreen || detailId != null) setCommandOpen(false);
  }, [token, recoveryScreen, detailId]);

  const createDirty = Boolean(
    newTask.trim() || newPriority !== "Medium" || newCategory !== "General" ||
    newDueDate || newRecurrence !== "None" || newReminder !== ""
  );
  const editingTask = tasks.find(task => task.id === editingId);
  const editDirty = Boolean(editingTask && (
    editTitle !== editingTask.title ||
    editPriority !== (editingTask.priority || "Medium") ||
    editCategory !== (editingTask.category || "General") ||
    editDueDate !== (editingTask.dueDate?.slice(0, 10) || "") ||
    editRecurrence !== (editingTask.recurrenceRule ?? "None") ||
    editReminder !== (editingTask.reminderDaysBefore == null ? "" : String(editingTask.reminderDaysBefore))
  ));
  const hasUnsavedWork = createDirty || editDirty || detailDirty;

  useEffect(() => {
    if (!hasUnsavedWork) return;
    const warnBeforeUnload = (event) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warnBeforeUnload);
    return () => window.removeEventListener("beforeunload", warnBeforeUnload);
  }, [hasUnsavedWork]);

  const clearDrafts = useCallback(() => {
    setNewTask("");
    setNewPriority("Medium");
    setNewCategory("General");
    setNewDueDate("");
    setNewRecurrence("None");
    setNewReminder("");
    setEditingId(null);
    setEditingError("");
    setEditVersion(null);
    setEditTitle("");
    setEditPriority("Medium");
    setEditCategory("General");
    setEditDueDate("");
    setEditRecurrence("None");
    setEditReminder("");
    setDetailId(null);
    setFocusId(null);
    setFocusMinutes(0);
    setDetailDirty(false);
    setCommandOpen(false);
  }, [setNewTask, setNewPriority, setNewCategory, setNewDueDate, setNewRecurrence,
    setNewReminder, setEditingId, setEditingError, setEditTitle, setEditPriority,
    setEditCategory, setEditDueDate, setEditRecurrence, setEditReminder]);

  // Clear account-specific drafts, filters, and transient UI on a session change.
  useEffect(() => {
    clearDrafts();
    setNotification(null);
    setPreferencesOpen(false);
    setView("all");
    setFilter("all");
    setSearch("");
    setSort("default");
    setCategoryFilter("all");
    setSelectedProject("all");
    setShowMoreInsights(false);
    setCreatedTaskIds(null);
  }, [token]);

  // Password reset links can arrive via same-tab hash navigation.
  useEffect(() => {
    const onHashChange = () => {
      if (!isResetLink()) return;
      if (hasUnsavedWork && !window.confirm("Discard unsaved TaskFlow changes?")) {
        // Never leave a rejected reset token visible in the address-bar fragment.
        window.history.replaceState(null, "", window.location.pathname + window.location.search);
        return;
      }
      clearDrafts();
      setRecoveryScreen(true);
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [hasUnsavedWork, clearDrafts]);

  const closePreferences = useCallback(() => setPreferencesOpen(false), []);
  const logout = () => {
    if (hasUnsavedWork && !window.confirm("Discard unsaved changes and log out?")) return;
    clearDrafts();
    clearAuth();
    setTasks([]);
    setError("");
    setNotification(null);
    dismissMove();
  };
  const discardCreateDraft = () => {
    if (addingTask) return;
    if (createDirty && !window.confirm("Discard your new task draft?")) return;
    setNewTask("");
    setNewPriority("Medium");
    setNewCategory("General");
    setNewDueDate("");
    setNewRecurrence("None");
    setNewReminder("");
  };

  // Pending deletions are hidden from the dashboard, but not removed from
  // the server until the Undo window expires.
  const visibleTasks = tasks.filter(task => !pendingDeleteIds.has(task.id));
  const { history, refreshHistory } = useCompletionHistory({ token, tasks, enabled: !loading && !error && (readStatus === "loaded" || readStatus === "confirmed-empty") && (!viewPreferences.preferences.dashboardHidden.includes("momentum") || (!viewPreferences.preferences.dashboardHidden.includes("insights") && showMoreInsights)), onUnauthorized: handleUnauthorized });
  const activeReminders = remindersDue(visibleTasks);
  const notifications = applyNotificationPreferences(
    buildNotifications(visibleTasks, notificationCenter.states), notificationSettings.preferences);
  const { completedCount, totalCount, activeCount, overdueCount, dueTodayCount, completionRate } = getTaskStats(visibleTasks);
  const detailTask = visibleTasks.find(task => task.id === detailId);
  const focusedTask = visibleTasks.find(task => task.id === focusId);
  const views = getTaskViews(visibleTasks);
  const projectTasks = selectedProject === "all" ? (views[view] ?? visibleTasks) :
    (views[view] ?? visibleTasks).filter(task => selectedProject === "none" ?
      task.projectId == null : String(task.projectId) === selectedProject);
  const normalFilteredTasks = selectTasks(projectTasks, {
    search,
    filter: view === "all" || view === "calendar" ? filter : "all",
    categoryFilter,
    sort: view === "upcoming" && sort === "default" ? "dueDate" : sort,
  });
  const filteredTasks = createdTaskIds === null ? normalFilteredTasks :
    normalFilteredTasks.filter(task => createdTaskIds.includes(task.id));

  // Jump to the new tasks only after the scoped view has rendered.
  useEffect(() => {
    if (createdTaskIds === null) return;
    const frame = requestAnimationFrame(() => {
      const heading = document.getElementById("created-tasks-heading");
      heading?.scrollIntoView({ block: "start", behavior: "auto" });
      heading?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [createdTaskIds]);

  const viewNewTasks = ids => {
    if (!Array.isArray(ids) || ids.length === 0) return;
    if (editDirty && !window.confirm("Discard unsaved task edits and view newly created tasks?")) return;
    if (editingId !== null) cancelEditingWithoutPrompt();
    // AI tasks have no due dates, so Today/Upcoming would hide them.
    setView("all");
    setSelectedProject("all");
    setFilter("all");
    setSearch("");
    setCategoryFilter("all");
    setSort("default");
    setCreatedTaskIds(ids);
  };

  const createProject = projects.status === "ready" && projects.projects.some(project =>
    String(project.id) === selectedProject)
    ? projects.projects.find(project => String(project.id) === selectedProject) : null;
  const form = {
    title: newTask, setTitle: setNewTask,
    priority: newPriority, setPriority: setNewPriority,
    category: newCategory, setCategory: setNewCategory,
    dueDate: newDueDate, setDueDate: setNewDueDate, adding: addingTask,
    recurrence: newRecurrence, setRecurrence: setNewRecurrence,
    reminder: newReminder, setReminder: setNewReminder,
    dirty: createDirty, discard: discardCreateDraft,
  };
  const filters = {
    status: filter, setStatus: setFilter,
    search, setSearch,
    category: categoryFilter, setCategory: setCategoryFilter,
    sort, setSort,
  };
  const editing = {
    id: editingId, error: editingError,
    reloadLatest: async () => {
      if (!window.confirm("Discard this draft and reload the latest task from the server?")) return;
      if (await reloadLatestTask()) cancelEditingWithoutPrompt();
    },
    title: editTitle, setTitle: setEditTitle,
    priority: editPriority, setPriority: setEditPriority,
    category: editCategory, setCategory: setEditCategory,
    dueDate: editDueDate, setDueDate: setEditDueDate,
    recurrence: editRecurrence, setRecurrence: setEditRecurrence,
    reminder: editReminder, setReminder: setEditReminder,
  };
  const cancelEditing = () => {
    if (editDirty && !window.confirm("Discard changes to this task?")) return;
    setEditingId(null);
    setEditingError("");
    setEditVersion(null);
    setEditTitle("");
    setEditPriority("Medium");
    setEditCategory("General");
    setEditDueDate("");
    setEditRecurrence("None");
    setEditReminder("");
  };
  const changeView = nextView => {
    if (nextView === view) { setCreatedTaskIds(null); return true; }
    if (editDirty && !window.confirm("Discard task edits and switch views?")) return false;
    if (editingId !== null) cancelEditingWithoutPrompt();
    setView(nextView);
    setCreatedTaskIds(null);
    return true;
  };
  const openTaskFromPalette = id => {
    if (editDirty && !window.confirm("Discard task edits and open another task?")) return false;
    if (editingId !== null) cancelEditingWithoutPrompt();
    setDetailId(id);
    return true;
  };
  const quickCreateFromPalette = () => {
    setQuickCreateSignal(count => count + 1);
    return true;
  };
  const cancelEditingWithoutPrompt = () => {
    setEditingId(null);
    setEditingError("");
    setEditVersion(null);
  };
  const actions = {
    add: event => addTask(event, createProject?.id ?? null), toggle: toggleTask, delete: deleteTask, undoDelete,
    openDetails: setDetailId, focus: id => {
      if (editDirty && !window.confirm("Discard unsaved task edits and enter Focus Mode?")) return;
      if (editingId !== null) cancelEditingWithoutPrompt();
      setFocusId(id);
    }, reschedule: rescheduleTask, undoMove, dismissMove, startEditing, save: editTask, cancelEditing, retry: retryFetchTasks,
  };
  const data = {
    tasks: visibleTasks, filteredTasks, totalCount, loading, readStatus, error, loadingTask, pendingDeletes, undoableMove,
    activeReminders,
  };

  if (!online && !recoveryScreen) return <OfflineWorkspace onSignOut={logout} />;

  if (!token || recoveryScreen) {
  return (
    <div className="app auth-page">
      <h1>TaskFlow</h1>
      <LanguageSelect />
      <p className="subtitle">
        {t("Stay organized. Get things done.")}
      </p>

      {recoveryScreen ? <AccountRecovery key="recovery" initialEmail={authEmail}
        onBack={() => setRecoveryScreen(false)} backLabel={t(token ? "Back to TaskFlow" : "Back to sign in")} /> : <form onSubmit={handleAuth} className="auth-form">
        <h2>
          {authMode === "login"
            ? t("Welcome back")
            : t("Create your account")}
        </h2>

        {sessionNotice && <p role="status" className="auth-success">{t(sessionNotice)}</p>}
        {authError && (
          <p
            role="alert"
            className={
              authError.startsWith("Account created!")
                ? "auth-success"
                : "auth-error"
            }
          >
            {t(authError)}
          </p>
        )}

        <input
          type="email"
          placeholder={t("Email address")}
          autoComplete="email"
          value={authEmail}
          onChange={(e) => setAuthEmail(e.target.value)}
          required
        />

        <input
          type="password"
          placeholder={t("Password")}
          autoComplete={
            authMode === "login"
              ? "current-password"
              : "new-password"
          }
          value={authPassword}
          onChange={(e) => setAuthPassword(e.target.value)}
          required
        />

        {authMode === "login" && <label className="auth-remember">
          <input type="checkbox" checked={rememberMe} onChange={event => setRememberMe(event.target.checked)} />
          {t("Remember me for 30 days")}
        </label>}
        {retrySession && <button type="button" onClick={retrySession}>{t("Restore session")}</button>}
        {retryLogout && <button type="button" disabled={authLoading} onClick={retryLogout}>{t("Finish signing out")}</button>}
        <button type="submit" disabled={authLoading || Boolean(retryLogout)}>
          {authLoading
            ? t("Please wait...")
            : authMode === "login"
              ? t("Sign In")
              : t("Create Account")}
        </button>

        <button
          type="button"
          className="auth-switch"
          onClick={switchAuthMode}
        >
          {authMode === "login"
            ? t("Need an account? Register")
            : t("Already have an account? Sign in")}
        </button>
        {authMode === "login" && <button type="button" className="auth-switch"
          onClick={() => setRecoveryScreen(true)}>{t("Forgot password?")}</button>}
      </form>}
      {!recoveryScreen && !token && <button type="button" className="demo-entry-button" onClick={onDemo}>
        <span aria-hidden="true">▶</span> {t("Try interactive demo")} <span aria-hidden="true">↗</span>
      </button>}
    </div>
  );
}



  return (
    <div className={`app ${viewPreferences.preferences.density === "compact" ? "density-compact" : ""}`}>
      {notification && (
        <div className={"notification " + (notification.type === "error" ? "notification-error" : "notification-success")} role={notification.type === "error" ? "alert" : "status"}>
          <span>{notification.type === "error" ? "!" : "✓"}</span>
          <span>{notification.message}</span>
          <button type="button" className="notification-close" onClick={() => setNotification(null)} aria-label={t("Dismiss notification")}>×</button>
        </div>
      )}
      <EmailVerificationNotice token={token} />
      <DashboardHeader logout={logout}
        offlineControl={(import.meta.env.PROD && "serviceWorker" in navigator) ? <label className="offline-opt-in">
          <input type="checkbox" checked={offlineEnabled} onChange={async event => {
            setOfflineError(false);
            if (!event.target.checked) {
              clearOfflineAccess();
              setOfflineEnabled(false);
              return;
            }
            if (!navigator.serviceWorker.controller || !enableOfflineAccess(token)) { setOfflineError(true); return; }
            setOfflineEnabled(true);
            await retryFetchTasks();
            if (hasOfflineAccess(token) && !readOfflineTasks()) setOfflineError(true);
            setOfflineEnabled(hasOfflineAccess(token));
          }} />
          <span>{t("Save tasks for offline viewing")}</span>
        </label> : null} notifications={notifications}
        notificationCenter={notificationCenter} notificationSettings={notificationSettings}
        accountIdentity={accountIdentity} onOpenTask={setDetailId} onOpenCommand={() => setCommandOpen(true)}
        onOpenPreferences={() => setPreferencesOpen(true)} preferencesReady={viewPreferences.status === "ready"} />
      <nav className="workspace-nav" aria-label={t("Workspace navigation")}>
        <a href="#workspace-tasks" onClick={event => { if (!changeView("all")) event.preventDefault(); }}>{t("Tasks")}</a>
        <a href="#workspace-tasks" onClick={event => { if (!changeView("calendar")) event.preventDefault(); }}>{t("Calendar")}</a>
        {!viewPreferences.preferences.dashboardHidden.includes("ai") && <a href="#workspace-ai">{t("TaskFlow AI")}</a>}
        {!viewPreferences.preferences.dashboardHidden.includes("projects") && projects.status === "ready" &&
          <a href="#workspace-projects">{t("Projects")}</a>}
      </nav>
      {offlineError && <p role="status">{t("Could not save an offline copy. Try again while connected.")}</p>}
      {(loading || readStatus === "pending") && !error ? (
        <section className="workspace-loading" role="status" aria-live="polite" aria-label={t("Loading workspace")}>
          <div className="workspace-loading-heading" />
          <div className="workspace-loading-cards" aria-hidden="true">
            {Array.from({ length: 4 }, (_, index) => <div key={index} className="workspace-loading-card" />)}
          </div>
        </section>
      ) : null}
      {viewPreferences.preferences.dashboardOrder.map(id => {
        const hidden = viewPreferences.preferences.dashboardHidden.includes(id);
        const ready = !error && (readStatus === "loaded" || readStatus === "confirmed-empty");
        if (hidden && id !== "ai") return null;
        if (!ready && ["overview", "momentum", "focus", "insights"].includes(id)) return null;
        switch (id) {
          case "overview": return <div key={id} data-dashboard-section={id}><DashboardOverview activeCount={activeCount} completedCount={completedCount} overdueCount={overdueCount} dueTodayCount={dueTodayCount} completionRate={completionRate} /></div>;
          case "momentum": return <div key={id} data-dashboard-section={id}><MomentumCard key={token} history={history} refreshHistory={refreshHistory} focusMinutes={focusMinutes} /></div>;
          case "focus": return <div key={id} data-dashboard-section={id}><DailyFocus tasks={visibleTasks} onOpenTask={setDetailId} onView={changeView} /></div>;
          case "insights": return <div key={id} data-dashboard-section={id}><section className="home-discover" aria-label="More insights">
            <button type="button" className="home-discover-toggle"
              aria-expanded={showMoreInsights} aria-controls="home-more-insights"
              onClick={() => setShowMoreInsights(value => !value)}>
              <span aria-hidden="true">✦</span>
              {showMoreInsights ? t("Hide insights") : t("Insights & rewards")}
              <span className="home-discover-chevron" aria-hidden="true">{showMoreInsights ? "−" : "+"}</span>
            </button>
            {showMoreInsights && <div id="home-more-insights">
              <WeeklyReview key={token} token={token} onUnauthorized={handleUnauthorized} aiCooldown={aiCooldown} />
              <ProgressionCard tasks={visibleTasks} projects={projects.status === "ready" ? projects.projects : []}
                token={token} onUnauthorized={handleUnauthorized} />
              <ProductivityInsights tasks={visibleTasks} token={token} history={history} refreshHistory={refreshHistory}
                onUnauthorized={handleUnauthorized} onOpenTask={setDetailId} />
            </div>}
          </section></div>;
          case "projects": return <div id="workspace-projects" key={id} data-dashboard-section={id}>{projects.status === "ready" && <ProjectShelf projects={projects.projects} tasks={visibleTasks}
        selection={selectedProject} onSelect={selection => { setSelectedProject(selection); setCreatedTaskIds(null); }}
        onCreate={projects.createProject} creating={projects.creating}
        onRename={projects.renameProject} renamingId={projects.renamingId} />}
      {projects.status === "failed" && <p className="project-load-error" role="alert">Projects could not load. Your tasks are still available.</p>}</div>;
          // Keep AI drafts mounted when hiding or reordering the hub.
          case "ai": return <div id="workspace-ai" key={id} data-dashboard-section={id} style={hidden ? {display:"none"} : undefined}><AiToolHub key={"ai-hub-" + token} token={token} tasks={visibleTasks}
        projects={projects.status === "ready" ? projects.projects : []}
        onUnauthorized={handleUnauthorized} onOpenTask={openTaskFromPalette}
        onTasksCreated={reloadLatestTask} onViewCreatedTasks={viewNewTasks}
        aiCooldown={aiCooldown} tasksReady={ready} workload={ready ? { overdueCount, dueTodayCount } : null} /></div>;
          default: return null;
        }
      })}
      <TaskPanel data={data} form={form} filters={filters} editing={editing} actions={actions}
        planner={{ view, setView: changeView, views, quickCreateSignal }}
        dayPlanning={{ token, onUnauthorized: handleUnauthorized,
          storageKey: viewPreferences.key && viewPreferences.key.replace("view-settings", "day-plan") }}
        createdTaskView={createdTaskIds === null ? null : {
          count: filteredTasks.length, onShowAll: () => setCreatedTaskIds(null),
        }} />
      {commandOpen && !detailTask && <CommandPalette tasks={visibleTasks}
        onClose={() => setCommandOpen(false)} onOpenTask={openTaskFromPalette}
        onChangeView={changeView} onQuickCreate={quickCreateFromPalette} />}
      {preferencesOpen && viewPreferences.status === "ready" && (
        <ViewPreferencesDialog preferences={viewPreferences.preferences} onSave={changes => { const saved = viewPreferences.update(changes); if (saved && changes.dashboardHidden.includes("projects")) { setSelectedProject("all"); setCreatedTaskIds(null); } return saved; }}
          onClose={closePreferences} />
      )}
      {focusedTask && !detailTask && (
        <FocusMode key={`${token}:${focusedTask.id}`} task={focusedTask} loadingTask={loadingTask}
          onClose={() => setFocusId(null)}
          onSessionFinished={minutes => setFocusMinutes(value => value + minutes)}
          onComplete={toggleTask}
          onOpenDetails={() => { setFocusId(null); setDetailId(focusedTask.id); }} />
      )}
      {detailTask && (
        <TaskDetails key={detailTask.id} task={detailTask} tasks={visibleTasks} onSave={saveDetails}
          token={token} onUnauthorized={handleUnauthorized}
          projects={projects.status === "ready" ? projects.projects : []}
          onAssignProject={projects.assignProject} assigningProject={projects.assigningId === detailTask.id}
          onReloadLatest={reloadLatestTask} onDirtyChange={setDetailDirty}
          onRestored={restored => {
            setTasks(current => current.map(task => task.id === restored.id ? restored : task));
            setDetailId(null);
            setDetailDirty(false);
            showNotification("Earlier task version restored.");
          }}
          onClose={() => { setDetailId(null); setDetailDirty(false); }} />
      )}
      {!detailTask && !commandOpen && <MobileBottomNav view={view} onChangeView={changeView}
        onQuickCreate={quickCreateFromPalette} />}
      <footer className="app-footer"><span>TaskFlow</span><span>Make room for what matters.</span></footer>
    </div>
  );
}

// Demo and the authenticated application are mutually exclusive React trees.
// In demo mode none of the authenticated data hooks mount or call the API.
function App() {
  const demoRequested = () => !isResetLink() && new URLSearchParams(window.location.search).get("demo") === "1";
  const [demoMode, setDemoMode] = useState(demoRequested);
  useEffect(() => {
    window.addEventListener("popstate", syncDemo);
    window.addEventListener("hashchange", syncDemo);
    function syncDemo() { setDemoMode(demoRequested()); }
    return () => {
      window.removeEventListener("popstate", syncDemo);
      window.removeEventListener("hashchange", syncDemo);
    };
  }, []);
  function enterDemo() {
    const url = new URL(window.location.href);
    url.searchParams.set("demo", "1");
    window.history.pushState(null, "", url);
    setDemoMode(true);
  }
  function leaveDemo() {
    const url = new URL(window.location.href);
    url.searchParams.delete("demo");
    window.history.replaceState(null, "", url);
    setDemoMode(false);
  }
  return demoMode ? <DemoWorkspace onExit={leaveDemo} /> : <LiveApp onDemo={enterDemo} />;
}

export default App;
