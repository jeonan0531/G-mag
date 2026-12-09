import { useLayoutEffect, useRef } from "react";
import { isPostListCategoryChange } from "../categoryLocation";
import { useLocation } from "react-router-dom";

export default function ScrollToTop() {
  const { pathname, search } = useLocation();

  useLayoutEffect(() => {
    const previous = window.history.scrollRestoration;
    window.history.scrollRestoration = "manual";
    return () => { window.history.scrollRestoration = previous; };
  }, []);

  const previousLocation = useRef(null);

  useLayoutEffect(() => {
    const lastLocation = previousLocation.current;
    previousLocation.current = { pathname, search };
    if (isPostListCategoryChange(lastLocation, { pathname, search })) return;
    // Run after the new route is rendered, before paint. Explicitly disable
    // CSS smooth scrolling so navigation cannot leave an animation in flight.
    const root = document.documentElement;
    const previous = root.style.scrollBehavior;
    root.style.scrollBehavior = "auto";
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
    root.style.scrollBehavior = previous;
  }, [pathname, search]);

  return null;
}
