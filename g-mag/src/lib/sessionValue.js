// JSON values for this tab's session. Blocked or damaged storage reads as null.
export function readSession(key) {
  try {
    return JSON.parse(window.sessionStorage.getItem(key));
  } catch {
    return null;
  }
}

export function writeSession(key, value) {
  try {
    window.sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // The page keeps working from component state.
  }
}
