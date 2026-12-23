"use client";
import { useCallback, useEffect, useState } from "react";

/** A Set<string> persisted in localStorage and kept in sync across components/tabs. */
export function useLocalList(key: string): [Set<string>, (id: string) => void] {
  const [set, setSet] = useState<Set<string>>(new Set());
  const read = useCallback(() => { try { setSet(new Set(JSON.parse(localStorage.getItem(key) ?? "[]"))); } catch { setSet(new Set()); } }, [key]);
  useEffect(() => { read(); window.addEventListener("storage", read); window.addEventListener(`jr-sync:${key}`, read); return () => { window.removeEventListener("storage", read); window.removeEventListener(`jr-sync:${key}`, read); }; }, [key, read]);
  const toggle = useCallback((id: string) => {
    let cur: string[] = []; try { cur = JSON.parse(localStorage.getItem(key) ?? "[]"); } catch { /* reset */ }
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [id, ...cur].slice(0, 500);
    localStorage.setItem(key, JSON.stringify(next)); window.dispatchEvent(new Event(`jr-sync:${key}`));
  }, [key]);
  return [set, toggle];
}
