export const SESSION_KEY = "taskflow_browser_session";
let activeSession;

function isCurrent(session) {
  return activeSession === session && session.id === localStorage.getItem(SESSION_KEY);
}

export function setBrowserSession(session) {
  activeSession = session;
}

export function requestBrowserSession(action, body) {
  return fetch("/browser-session/" + action, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-TaskFlow-Session": "1" },
    body: JSON.stringify(body ?? {}),
    credentials: "same-origin",
  });
}

export function changeBrowserSession(callback) {
  return navigator.locks ? navigator.locks.request("taskflow-browser-session", callback) : callback();
}

export async function readBrowserSession(response) {
  const { sessionId, accessToken, expiresIn } = await response.json();
  if (typeof sessionId !== "string" || !sessionId || typeof accessToken !== "string" ||
      !accessToken || !Number.isFinite(expiresIn) || expiresIn <= 0) {
    throw new Error("The sign-in service returned an invalid session. Please try again.");
  }
  return { id: sessionId, accessToken, expiresAt: Date.now() + expiresIn * 1000 };
}

async function renew(session) {
  if (!session.refreshing) {
    session.refreshing = (async () => {
      const response = await requestBrowserSession("refresh");
      if (response.status === 401) return false;
      if (!response.ok) throw new Error("Unable to renew your session. Please retry.");
      const next = await readBrowserSession(response);
      if (next.id !== session.id || !isCurrent(session)) return false;
      session.accessToken = next.accessToken;
      session.expiresAt = next.expiresAt;
      return true;
    })().finally(() => { session.refreshing = null; });
  }
  return session.refreshing;
}

export async function fetchForSession(url, options = {}) {
  if (globalThis.navigator?.onLine === false) throw new TypeError("The device is offline.");
  const headers = new Headers(options.headers);
  const authorization = headers.get("Authorization");
  if (!authorization) return fetch(url, options);

  const session = activeSession;
  const rejected = () => new Response(null, { status: 401 });
  if (!session || authorization !== "Bearer " + session.id) return rejected();

  const send = () => {
    headers.set("Authorization", "Bearer " + session.accessToken);
    return fetch(url, { ...options, headers });
  };

  if (Date.now() >= session.expiresAt - 15_000 && !await renew(session)) return rejected();
  options.signal?.throwIfAborted();
  if (!isCurrent(session)) return rejected();

  const sentToken = session.accessToken;
  const response = await send();
  if (response.status !== 401 || !isCurrent(session)) return response;
  if (sentToken === session.accessToken && !await renew(session)) return response;
  options.signal?.throwIfAborted();
  return isCurrent(session) ? send() : response;
}
