import { useEffect, useRef } from "react";

// Opening a form disables or replaces the button that opened it. Remember that
// button by key, and focus it again once a cancelled form has closed.
export default function useReturnFocus(open) {
  const triggers = useRef(new Map());
  const pending = useRef(null);

  useEffect(() => {
    if (open || pending.current === null) return;
    triggers.current.get(pending.current)?.focus();
    pending.current = null;
  }, [open]);

  return {
    trigger: key => element => {
      if (element) triggers.current.set(key, element);
      else triggers.current.delete(key);
    },
    returnTo: key => { pending.current = key; },
  };
}
