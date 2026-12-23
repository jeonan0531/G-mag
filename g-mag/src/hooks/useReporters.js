import { useEffect, useState } from "react";
import { fetchReporterByUsername, fetchReporters } from "../services/reporters";

// undefined requests the directory, null disables the request on unrelated pages.
export default function useReporters(username) {
  const [result, setResult] = useState(null);
  useEffect(() => {
    setResult(null);
    if (username === null) return;
    let active = true;
    const request = username === undefined
      ? fetchReporters().then(reporters => ({ reporters }))
      : fetchReporterByUsername(username).then(reporter => ({ reporter }));
    request.then(
      data => { if (active) setResult({ username, ...data }); },
      error => { if (active) setResult({ username, error }); }
    );
    return () => { active = false; };
  }, [username]);
  return result && result.username === username ? result : { loading: username !== null };
}
