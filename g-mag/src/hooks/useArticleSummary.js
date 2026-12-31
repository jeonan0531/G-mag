import { useEffect, useState } from "react";
import { leadText, readingMinutes } from "../lib/articleText";
import { readArticleBody } from "../services/articles";

// The list query carries no bodies, so only the featured article's text is fetched.
// Static fallback articles are code modules and simply have no summary.
export default function useArticleSummary(post) {
  const id = post && !post.isLegacyStatic ? post.id : null;
  const [summary, setSummary] = useState(null);
  useEffect(() => {
    if (id === null) return;
    let current = true;
    const save = html => {
      if (current) setSummary({ id, lead: leadText(html), minutes: readingMinutes(html) });
    };
    readArticleBody(id).then(save, () => save(null));
    return () => { current = false; };
  }, [id]);
  if (id === null) return { loading: false, lead: "", minutes: null };
  return summary?.id === id ? { ...summary, loading: false } : { loading: true, lead: "", minutes: null };
}
