import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";

export default function ScrollToTopButton() {
  const { pathname } = useLocation();
  const hidden = /^\/(studio|admin|login)(\/|$)/i.test(pathname);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (hidden) return;
    const update = () => setVisible(window.scrollY >= 400);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, [hidden]);

  if (hidden || !visible) return null;

  function scrollUp() {
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
  }

  return (
    <button type="button" className="scroll-top" aria-label="맨 위로 이동" onClick={scrollUp}>
      <span aria-hidden="true">↑</span>
    </button>
  );
}
