import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { useLocation } from "react-router-dom";
import { ALL, filterByCategory, isCategoryId } from "../articleMeta";
import { articleDirectory } from "../articlePaths";
import { dailyOrder, dailyPicks, kstDay, nextPicks, untilNextKstDay } from "../lib/dailyPicks";
import { readSession, writeSession } from "../lib/sessionValue";

// [{ entry, category, picks, daily }], most recent visit last. `picks` maps a tab to its featured
// article. `daily` maps "day:tab" to { round, keys }: how often the reader asked for other
// recommendations, and the ones shown.
const VISITS_KEY = "gmag-home-visits";
const MAX_VISITS = 30;
const SECTION_SIZE = 3;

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

// Today in Korea, and a function that checks it again. An open page changes at midnight; since
// background tabs and sleeping computers delay timers, it also checks when the reader returns.
function useKstDay() {
  const [day, setDay] = useState(() => kstDay(Date.now()));
  const checkDay = useCallback(() => {
    const today = kstDay(Date.now());
    setDay(today);
    return today;
  }, []);
  useEffect(() => {
    let timer;
    const update = () => {
      clearTimeout(timer);
      checkDay();
      timer = setTimeout(update, untilNextKstDay(Date.now()));
    };
    update();
    document.addEventListener("visibilitychange", update);
    window.addEventListener("focus", update);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("focus", update);
    };
  }, [checkDay]);
  return [day, checkDay];
}

// The selected tab and its random featured article for one home visit. They never enter the
// address, so page views stay unchanged. Going back, forward or reloading restores the visit;
// a new visit starts on all articles and keeps showing the featured articles seen last.
//
// Recommendations are the older articles in an order that changes daily and is the same for
// everyone with the same candidates. Only this visit remembers which ones it showed, so they
// stay when an article is published meanwhile.
//
// State only changes when the reader picks a tab or asks for other articles. The first featured
// article and recommendations are derived and saved as derived, so nothing can undo a choice.
export function useHomeVisit(entry, posts) {
  const [seed] = useState(() => Math.random());
  const [day, checkDay] = useKstDay();
  const [{ category, picks, daily }, setVisit] = useState(() => {
    const visits = storedVisits();
    const saved = visits.find(item => item?.entry === entry);
    return {
      category: isCategoryId(saved?.category) ? saved.category : ALL,
      picks: (saved ?? visits[visits.length - 1])?.picks ?? {},
      daily: saved?.daily ?? {},
    };
  });

  const inCategory = filterByCategory(posts, category);
  const featured = inCategory.find(post => articleDirectory(post) === picks[category])
    ?? inCategory[Math.floor(seed * inCategory.length)] ?? null;
  const featuredKey = featured && articleDirectory(featured);

  const others = inCategory.filter(post => post !== featured);
  const latest = others.slice(0, SECTION_SIZE);
  const dayKey = `${day}:${category}`;
  const archive = dailyOrder(others.slice(SECTION_SIZE), dayKey);
  const recommended = dailyPicks(archive, SECTION_SIZE, daily[dayKey]);
  const round = daily[dayKey]?.round ?? 0;
  const withRecommended = (posts, nextRound) => (
    { ...daily, [dayKey]: { round: nextRound, keys: posts.map(articleDirectory) } }
  );

  // The visit including what was derived for the current tab. While the catalog loads nothing is
  // shown yet, and what was saved must survive.
  const shown = {
    category,
    picks: featuredKey ? { ...picks, [category]: featuredKey } : picks,
    daily: recommended.length ? withRecommended(recommended, round) : daily,
  };

  // Every render here follows a change of the visit, the day or the catalog.
  useEffect(() => {
    const otherVisits = storedVisits().filter(item => item?.entry !== entry);
    writeSession(VISITS_KEY, [...otherVisits, { entry, ...shown }].slice(-MAX_VISITS));
  });

  function selectCategory(next) {
    setVisit({ ...shown, category: next });
  }
  function shuffle() {
    const next = others[Math.floor(Math.random() * others.length)];
    if (next) setVisit({ ...shown, picks: { ...shown.picks, [category]: articleDirectory(next) } });
  }
  function recommendMore() {
    // Past midnight the new day's first recommendations are the other ones.
    if (checkDay() !== day) return;
    const posts = nextPicks(archive, SECTION_SIZE, round + 1, recommended);
    setVisit({ ...shown, daily: withRecommended(posts, round + 1) });
  }
  return {
    category, inCategory, featured, latest, recommended, selectCategory,
    shuffle: others.length > 0 ? shuffle : null,
    recommendMore: archive.length > SECTION_SIZE ? recommendMore : null,
  };
}
