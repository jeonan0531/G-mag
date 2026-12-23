import { useEffect, useRef, useState } from "react";
import { removeDraft } from "../lib/articleDraft";

export function readBackup(key) {
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (saved && typeof saved.title === "string" && Array.isArray(saved.tags) &&
        saved.tags.every(tag => typeof tag === "string")) return saved;
  } catch {
    // An unreadable backup must not prevent opening the server copy.
  }
  return null;
}

export function formatTime(value) {
  if (!value || !Number.isFinite(Date.parse(value))) return "시각 정보 없음";
  return new Date(value).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", hour12: false });
}

function writeBackup(key, pending) {
  if (!pending.current) return false;
  const savedAt = new Date().toISOString();
  localStorage.setItem(key, JSON.stringify({ ...pending.current, savedAt }));
  pending.current = null;
  return true;
}

export default function useLocalDraft(key, initial, restored, updatedAt) {
  // Never rebase a restored draft on a newer server copy without reviewing it.
  const [baseUpdatedAt, setBaseUpdatedAt] = useState(restored ? initial.baseUpdatedAt : updatedAt);
  const [value, setValue] = useState(initial);
  const latest = useRef(initial);
  const [status, setStatus] = useState(restored ? "복구됨 · 서버 저장 전" : "");
  const pending = useRef(null);
  const dirty = useRef(restored);

  function change(patch) {
    const next = { ...latest.current, ...patch, baseUpdatedAt: baseUpdatedAt ?? null };
    latest.current = next;
    dirty.current = true;
    pending.current = next;
    setStatus("저장되지 않은 변경사항");
    setValue(next);
  }

  useEffect(() => {
    if (!pending.current) return;
    const timer = setTimeout(() => {
      try {
        if (writeBackup(key, pending)) setStatus("이 브라우저에 임시저장됨");
      } catch {
        setStatus("브라우저에 저장할 수 없습니다. 서버에 임시저장해 주세요.");
      }
    }, 600);
    return () => clearTimeout(timer);
  }, [key, value]);

  useEffect(() => {
    function flush() {
      try { writeBackup(key, pending); } catch { /* best effort on exit */ }
    }
    function warn(event) {
      if (!dirty.current) return;
      flush();
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      flush();
    };
  }, [key]);

  function clear() {
    dirty.current = false;
    pending.current = null;
    removeDraft(key);
    setStatus("");
  }

  function markSaved(saved, fields) {
    clear();
    setBaseUpdatedAt(saved.updated_at);
    latest.current = fields;
    setValue(fields);
    setStatus("임시저장했습니다. " + formatTime(saved.updated_at));
  }

  return { value, change, status, clear, baseUpdatedAt, markSaved };
}
