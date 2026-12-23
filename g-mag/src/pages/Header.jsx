import { useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";

const menu = [
  ["/", "Startseite"], ["/about", "Über uns"], ["/exchange", "Erfahrungsberichte"],
  ["/memoir", "Rückblick"], ["/reporters", "Redaktion"],
];

export default function Header() {
  const { reporter, loading, signOut } = useAuth();
  const { pathname } = useLocation();
  const solid = /^\/(reporters?|studio|admin|login)(\/|$)/i.test(pathname);
  const [expanded, setExpanded] = useState(false);
  const [error, setError] = useState(false);

  async function logout() {
    setError(false);
    try {
      await signOut();
    } catch {
      setError(true);
    }
  }

  return <nav className={`navbar navbar-expand-lg navbar-light${solid ? " desk-nav" : ""}`} id="mainNav">
    <div className="container px-4 px-lg-5">
      <NavLink className="navbar-brand" to="/" onClick={() => setExpanded(false)}>German Magazine</NavLink>
      <button className="navbar-toggler" type="button" onClick={() => setExpanded(!expanded)}
        aria-controls="navbarResponsive" aria-expanded={expanded} aria-label="메뉴 열기 및 닫기">
        Menu <i className="fas fa-bars" />
      </button>
      <div className={`collapse navbar-collapse${expanded ? " show" : ""}`} id="navbarResponsive"
        onClick={event => { if (event.target.closest("a")) setExpanded(false); }}>
        <ul className="navbar-nav ms-auto py-3 py-lg-0">
          {menu.map(([path, label]) => <li className="nav-item" key={path}>
            <NavLink className="nav-link px-lg-2 px-xl-3 py-2 py-lg-4" to={path}>{label}</NavLink>
          </li>)}
        </ul>
        {!loading && <div className="desk-nav-actions">
          {reporter ? <>
            <NavLink to="/studio">스튜디오</NavLink>
            {reporter.role === "admin" && <NavLink to="/admin">관리</NavLink>}
            <button type="button" onClick={logout}>로그아웃</button>
            {error && <span role="alert">로그아웃 실패</span>}
          </> : <NavLink to="/login">기자 로그인</NavLink>}
        </div>}
      </div>
    </div>
  </nav>;
}
