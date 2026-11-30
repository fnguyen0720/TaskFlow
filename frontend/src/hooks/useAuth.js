import { clearOfflineAccess } from "../utils/offlineTasks.js";
import { useEffect, useRef, useState } from "react";
import { getAuthErrorMessage } from "../utils/authErrors.js";
import { fetchWithDiagnostics } from "../utils/diagnostics.js";
import {
  changeBrowserSession, readBrowserSession, requestBrowserSession, SESSION_KEY, setBrowserSession,
} from "../utils/browserSession.js";

const API_BASE_URL = import.meta.env.VITE_API_URL || "http://localhost:5143";
const SIGNING_OUT = "signing-out:";
const isSigningOut = value => Boolean(value?.startsWith(SIGNING_OUT));

export function useAuth() {
  const [token, setToken] = useState("");
  const tokenRef = useRef("");
  const attempt = useRef(0);
  const [authMode, setAuthMode] = useState("login");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(false);
  const [authLoading, setAuthLoading] = useState(() => Boolean(localStorage.getItem(SESSION_KEY)));
  const [authError, setAuthError] = useState("");
  const [sessionNotice, setSessionNotice] = useState("");

  const applySession = (session) => {
    setBrowserSession(session);
    tokenRef.current = session?.id || "";
    setToken(tokenRef.current);
  };

  const signOut = async () => {
    setAuthLoading(true);
    setAuthError("");
    try {
      await changeBrowserSession(async () => {
        const marker = localStorage.getItem(SESSION_KEY);
        if (!isSigningOut(marker)) return;
        const response = await requestBrowserSession("logout", { sessionId: marker.slice(SIGNING_OUT.length) });
        if (!response.ok && response.status !== 409) throw new Error("Sign-out failed");
        if (marker === localStorage.getItem(SESSION_KEY)) localStorage.removeItem(SESSION_KEY);
      });
    } catch {
      setSessionNotice("Could not finish signing out. Try again when you are connected.");
    } finally {
      setAuthLoading(false);
    }
  };

  const logout = (reason = "manual", expectedToken) => {
    if (expectedToken !== undefined && tokenRef.current !== expectedToken) return;
    ++attempt.current;
    const marker = localStorage.getItem(SESSION_KEY);
    const current = tokenRef.current || (reason === "manual" && !navigator.onLine && !isSigningOut(marker) ? marker : "");
    if (current && current === marker) clearOfflineAccess();
    const isCurrent = current === localStorage.getItem(SESSION_KEY);
    applySession(null);
    setAuthPassword("");
    setAuthError("");
    setSessionNotice(reason === "expired"
      ? "Your session expired. Sign in again to securely load your tasks."
      : "");
    if (!isCurrent) return;
    if (reason === "manual") {
      localStorage.setItem(SESSION_KEY, SIGNING_OUT + current);
      if (navigator.onLine) void signOut();
    } else {
      localStorage.removeItem(SESSION_KEY);
    }
  };

  const restoreSession = async () => {
    const expected = localStorage.getItem(SESSION_KEY);
    if (!expected || isSigningOut(expected) || !navigator.onLine) {
      setAuthLoading(false);
      return;
    }
    const requestId = ++attempt.current;
    setAuthLoading(true);
    setAuthError("");
    try {
      const response = await requestBrowserSession("refresh");
      if (requestId !== attempt.current || expected !== localStorage.getItem(SESSION_KEY)) return;
      if (response.status === 401) {
        clearOfflineAccess();
        localStorage.removeItem(SESSION_KEY);
        setSessionNotice("Your session expired. Sign in again to securely load your tasks.");
        return;
      }
      if (!response.ok) throw new Error("Session restoration failed");
      const session = await readBrowserSession(response);
      if (requestId !== attempt.current || expected !== localStorage.getItem(SESSION_KEY)) return;
      if (session.id !== expected) {
        clearOfflineAccess();
        localStorage.removeItem(SESSION_KEY);
        setSessionNotice("Your session changed in another tab. Sign in to continue.");
        return;
      }
      applySession(session);
      setSessionNotice("");
    } catch {
      if (requestId === attempt.current) setAuthError("Could not restore your session. Check your connection and try again.");
    } finally {
      if (requestId === attempt.current) setAuthLoading(false);
    }
  };

  useEffect(() => {
    localStorage.removeItem("taskflow_token");
    const reconnect = () => {
      if (!navigator.onLine) { setAuthLoading(false); return; }
      if (isSigningOut(localStorage.getItem(SESSION_KEY))) void signOut();
      else if (!tokenRef.current) void restoreSession();
    };
    reconnect();
    window.addEventListener("online", reconnect);
    const onStorage = event => {
      if (event.key !== SESSION_KEY && event.key !== null) return;
      ++attempt.current;
      applySession(null);
      setAuthLoading(false);
      setAuthPassword("");
      setAuthError("");
      setSessionNotice(!event.newValue || isSigningOut(event.newValue)
        ? "You signed out in another tab. Sign in to continue."
        : "Your session changed in another tab. Sign in to continue.");
    };
    window.addEventListener("storage", onStorage);
    return () => {
      ++attempt.current;
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("online", reconnect);
    };
    // This subscription only uses stable refs and state setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleAuth = async (e) => {
    e.preventDefault();
    if (authLoading) return;
    if (isSigningOut(localStorage.getItem(SESSION_KEY))) {
      await signOut();
      return;
    }
    const requestId = ++attempt.current;
    setAuthLoading(true);
    setAuthError("");
    setSessionNotice("");
    const isRegistering = authMode === "register";
    try {
      await changeBrowserSession(async () => {
        if (requestId !== attempt.current) return;
        const response = isRegistering
          ? await fetchWithDiagnostics(API_BASE_URL + "/register", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: authEmail, password: authPassword }),
          }, "authentication")
          : await requestBrowserSession("login", { email: authEmail, password: authPassword, rememberMe });
        if (!response.ok) {
          if (response.status === 429 || response.status >= 500) {
            throw new Error("Sign-in service is temporarily unavailable. Please try again.");
          }
          throw new Error(await getAuthErrorMessage(response, { registering: isRegistering }));
        }
        if (isRegistering) {
          if (requestId !== attempt.current) return;
          setAuthMode("login");
          setAuthPassword("");
          setAuthError("Account created! Please sign in.");
          return;
        }
        const session = await readBrowserSession(response);
        clearOfflineAccess();
        localStorage.setItem(SESSION_KEY, session.id);
        if (requestId !== attempt.current) return;
        applySession(session);
        setAuthPassword("");
      });
    } catch (error) {
      if (requestId !== attempt.current) return;
      setAuthError(error instanceof TypeError
        ? "Cannot reach the sign-in service. Check your connection and try again."
        : error.message || "Unable to sign in. Please retry.");
    } finally {
      if (requestId === attempt.current) setAuthLoading(false);
    }
  };

  const switchAuthMode = () => {
    if (authLoading) return;
    setAuthMode(mode => mode === "login" ? "register" : "login");
    setAuthError("");
    setSessionNotice("");
  };

  return { token, authMode, authEmail, setAuthEmail, authPassword, setAuthPassword,
    rememberMe, setRememberMe, authLoading, authError, sessionNotice, logout, handleAuth, switchAuthMode,
    retrySession: authError.startsWith("Could not restore") ? restoreSession : null,
    retryLogout: isSigningOut(localStorage.getItem(SESSION_KEY)) ? signOut : null };
}
