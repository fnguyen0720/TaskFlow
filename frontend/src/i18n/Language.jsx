import { createContext, useContext, useEffect, useState } from "react";
import vi from "./vi.js";

const key = "taskflow_language";
const Language = createContext({ language: "en", t: format });

function format(text, values) {
  return values ? text.replace(/\{(\w+)\}/g, (match, name) =>
    Object.hasOwn(values, name) ? String(values[name]) : match) : text;
}

export function LanguageProvider({ children }) {
  const [language, setLanguage] = useState(() => {
    try { return localStorage.getItem(key) === "vi" ? "vi" : "en"; }
    catch { return "en"; }
  });

  useEffect(() => {
    document.documentElement.lang = language;
    try { localStorage.setItem(key, language); } catch { /* storage may be disabled */ }
  }, [language]);

  const t = (text, values) => format(language === "vi" && Object.hasOwn(vi, text) ? vi[text] : text, values);
  return <Language.Provider value={{ language, setLanguage, t }}>{children}</Language.Provider>;
}

export function useLanguage() {
  return useContext(Language);
}

export function LanguageSelect() {
  const { language, setLanguage, t } = useLanguage();
  return <select className="language-select" aria-label={t("Language")} value={language}
    onChange={event => setLanguage(event.target.value)}>
    <option value="en" lang="en">English</option>
    <option value="vi" lang="vi">Tiếng Việt</option>
  </select>;
}
