import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { useLocation } from "react-router-dom";
import { ALL, filterByCategory, isCategoryId } from "../articleMeta";
import { articleDirectory } from "../articlePaths";
import { readSession, writeSession } from "../lib/sessionValue";

// [{ entry, category, picks }], most recent visit last. `picks` maps a tab to its featured article.
const VISITS_KEY = "gmag-home-visits";
const MAX_VISITS = 30;

function storedVisits() {
  const visits = readSession(VISITS_KEY);
  return Array.isArray(visits) ? visits : [];
}

// Identifies one entry of the browser history. React Router calls the first entry of every
// page load "default", so that one carries its own id in history.state, which survives reloads.
export function useHistoryEntry() {
  const { key } = useLocation();
  const [newId] = useState(() => `load-${Date.now()}`);
  const entry = useMemo(
    () => (key === "default" ? window.history.state?.gmagEntry ?? newId : key),
    [key, newId]
  );
  // A layout effect runs with the commit, so no click can move the history before the id is saved.
  useLayoutEffect(() => {
    const { state } = window.history;
    if (key !== "default" || state?.gmagEntry === entry) return;
    window.history.replaceState({ ...state, gmagEntry: entry }, "");
  }, [key, entry]);
  return entry;
}

// The selected tab and its random featured article for one home visit. They never enter the
// address, so page views stay unchanged. Going back, forward or reloading restores the visit;
// a new visit starts on all articles and keeps showing the featured articles seen last.
//
// State only changes when the reader picks a tab or asks for another article. The first
// featured article is derived from `seed` and saved as derived, so nothing can undo a choice.
export function useHomeVisit(entry, posts) {
  const [seed] = useState(() => Math.random());
  const [{ category, picks }, setVisit] = useState(() => {
    const visits = storedVisits();
    const saved = visits.find(item => item?.entry === entry);
    return {
      category: isCategoryId(saved?.category) ? saved.category : ALL,
      picks: (saved ?? visits[visits.length - 1])?.picks ?? {},
    };
  });

  const inCategory = filterByCategory(posts, category);
  const featured = inCategory.find(post => articleDirectory(post) === picks[category])
    ?? inCategory[Math.floor(seed * inCategory.length)] ?? null;
  const featuredKey = featured && articleDirectory(featured);

  useEffect(() => {
    const others = storedVisits().filter(item => item?.entry !== entry);
    const shown = featuredKey ? { ...picks, [category]: featuredKey } : picks;
    writeSession(VISITS_KEY, [...others, { entry, category, picks: shown }].slice(-MAX_VISITS));
  }, [entry, category, picks, featuredKey]);

  function selectCategory(next) {
    // Keep what the tab being left was showing.
    setVisit(current => ({
      category: next,
      picks: featuredKey ? { ...current.picks, [category]: featuredKey } : current.picks,
    }));
  }
  function shuffle() {
    const others = inCategory.filter(post => post !== featured);
    const next = others[Math.floor(Math.random() * others.length)];
    if (next) setVisit(current => ({ ...current, picks: { ...current.picks, [category]: articleDirectory(next) } }));
  }
  return { category, inCategory, featured, selectCategory, shuffle };
}
