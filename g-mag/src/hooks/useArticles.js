import { useEffect, useState } from "react";
import { articleRouteKey, findArticle } from "../articlePaths";
import { isSupabaseConfigured } from "../lib/supabase";
import { listArticles, readArticle, staticArticles } from "../services/articles";

// No argument loads the list. A null match disables requests on non-article routes.
export default function useArticles(params) {
  const key = params === undefined ? "list" : params && articleRouteKey(params);
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    setResult(null);
    if (!key) return;
    let current = true;
    const request = key === "list" ? listArticles().then(posts => ({ posts })) : readArticle(key);
    request.then(
      data => { if (current) setResult({ key, ...data }); },
      error => { if (current) setResult({ key, posts: [], error }); }
    );
    return () => { current = false; };
  }, [key]);

  if (!key) return { posts: [], post: null };
  if (!isSupabaseConfigured) {
    return { posts: staticArticles, post: params && findArticle(staticArticles, params) };
  }
  if (result?.key !== key) return { posts: [], loading: true };
  return result;
}
