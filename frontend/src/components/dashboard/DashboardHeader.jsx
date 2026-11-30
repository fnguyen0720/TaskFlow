import { useLanguage, LanguageSelect } from "../../i18n/Language.jsx";
import NotificationCenter from "./NotificationCenter.jsx";

export default function DashboardHeader({ logout, notifications, notificationCenter, notificationSettings, accountIdentity, onOpenTask, onOpenCommand, onOpenPreferences, preferencesReady, offlineControl }) {
  const { t } = useLanguage();
  return (
    <header className="dashboard-header">
      <div>
        <h1>TaskFlow<span className="brand-period">.</span></h1>
      </div>
      <div className="dashboard-header-actions">
        <LanguageSelect />
        {offlineControl}
        <div className="account-identity" aria-live="polite">
          {accountIdentity.status === "loaded" ? (
            <span className="account-identity-email" title={accountIdentity.email}>
              {t("Signed in as")} <strong>{accountIdentity.email}</strong>
            </span>
          ) : accountIdentity.status === "failed" ? (
            <span className="account-identity-unavailable">{t("Account unavailable")} <button type="button" onClick={accountIdentity.retry}>{t("Retry")}</button></span>
          ) : <span className="account-identity-pending">{t("Checking account…")}</span>}
        </div>
        <button type="button" className="workspace-settings-button" onClick={onOpenPreferences}
          disabled={!preferencesReady} aria-label={t("Workspace settings")}>{t("Settings")}</button>
        <button type="button" className="command-launcher" onClick={onOpenCommand} aria-label={t("Open search and commands")}>{t("Search")} <kbd>⌘K</kbd></button>
        <NotificationCenter notifications={notifications} loading={notificationCenter.loading}
          error={notificationCenter.error} pending={notificationCenter.pending}
          onUpdate={notificationCenter.update}
          onMarkAllRead={notificationCenter.markAllRead}
          settings={notificationSettings}
          onOpenTask={onOpenTask} />
        <button type="button" className="logout-button" onClick={logout}>{t("Log out ↗")}</button>
      </div>
    </header>
  );
}
