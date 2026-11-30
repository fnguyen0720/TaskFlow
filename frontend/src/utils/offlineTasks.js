import { SESSION_KEY } from "./browserSession.js";

export const OFFLINE_KEY = "taskflow_offline_tasks";
export const OFFLINE_MAX_AGE = 24 * 60 * 60 * 1000;

function read() {
  try {
    const copy = JSON.parse(localStorage.getItem(OFFLINE_KEY));
    return copy && copy.session === localStorage.getItem(SESSION_KEY) ? copy : null;
  } catch {
    return null;
  }
}

export function hasOfflineAccess(session) {
  return Boolean(session && read()?.session === session);
}

export function clearOfflineAccess() {
  try { localStorage.removeItem(OFFLINE_KEY); } catch { /* storage unavailable */ }
}

export function enableOfflineAccess(session) {
  if (!session || session !== localStorage.getItem(SESSION_KEY)) return false;
  try {
    localStorage.setItem(OFFLINE_KEY, JSON.stringify({ session }));
    return true;
  } catch {
    return false;
  }
}

export function saveOfflineTasks(session, tasks) {
  if (!hasOfflineAccess(session)) return false;
  try {
    const summary = tasks.map(({ id, title, completed, priority, dueDate }) => ({
      id, title, completed, priority, dueDate,
    }));
    localStorage.setItem(OFFLINE_KEY, JSON.stringify({ session, savedAt: Date.now(), tasks: summary }));
    return true;
  } catch {
    clearOfflineAccess();
    return false;
  }
}

export function readOfflineTasks() {
  const copy = read();
  if (!Array.isArray(copy?.tasks) || !Number.isFinite(copy.savedAt)) return null;
  if (copy.savedAt > Date.now() || Date.now() - copy.savedAt >= OFFLINE_MAX_AGE) {
    return null;
  }
  return copy;
}
