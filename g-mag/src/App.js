import React from "react";
import HomePage from "./pages/Home.jsx";
import RootLayout from "./pages/Root.jsx";
import AboutPage from "./pages/About.jsx";
import { createBrowserRouter, isRouteErrorResponse, Link, RouterProvider, useRouteError } from "react-router-dom";
import { AuthProvider } from "./contexts/AuthContext";
import ProtectedRoute from "./components/ProtectedRoute";
import AdminRoute from "./components/AdminRoute";
import Login from "./pages/Login";
import Reporters from "./pages/ReportersPage";
import ReporterProfile from "./pages/ReporterProfile";
import Studio from "./pages/Studio";
import StudioProfile from "./pages/StudioProfile";
import "./studio.css";
import ExchangePage from "./pages/Exchange.jsx";
import { leeInterview } from "./pages/이군호/1/interview";
import { jangInterview } from "./pages/장채홍/1/interview";
import MemoirPage from "./pages/memoir.jsx";
import PostPage from "./pages/Post.jsx";
import PostListPage from "./pages/PostList.jsx";
import "bootstrap/dist/js/bootstrap.bundle.min.js";
import Quiz from "./pages/Quiz.jsx";
const Admin = React.lazy(() => import("./pages/Admin"));

const router = createBrowserRouter([
  {
    path: "/",
    element: <RootLayout />,
    errorElement: <RouteError />,
    children: [
      { path: "/", element: <HomePage /> },
      { path: "/about", element: <AboutPage /> },
      { path: "/login", element: <Login /> },
      {
        path: "/admin", element: <AdminRoute />, children: [
          { index: true, element: <React.Suspense fallback={<main className="desk-status">관리 화면을 불러오는 중…</main>}>
            <Admin />
          </React.Suspense> },
        ],
      },
      { path: "/reporters", element: <Reporters /> },
      { path: "/reporter/:username", element: <ReporterProfile /> },
      {
        path: "/studio", element: <ProtectedRoute />, children: [
          { index: true, element: <Studio /> },
          { path: "profile", element: <StudioProfile /> },
          { path: "write", lazy: studioEditor },
          { path: "edit/:id", lazy: studioEditor },
          { path: "*", element: <Studio /> },
        ],
      },
      { path: "/exchange", element: <ExchangePage /> },
      {
        path: leeInterview.path,
        lazy: async () => ({ Component: (await import("./pages/이군호/1/Content")).default }),
      },
      {
        path: jangInterview.path,
        lazy: async () => ({ Component: (await import("./pages/장채홍/1/Content")).default }),
      },
      { path: "/memoir", element: <MemoirPage /> },
      { path: "/post/:id", element: <PostPage /> },
      { path: "/post/:name/:id", element: <PostPage /> },
      { path: "/post/:cohort/:name/:id", element: <PostPage /> },
      { path: "/post", element: <PostPage /> },
      { path: "/postlist", element: <PostListPage /> },
      { path: "/quiz", element: <Quiz /> },
    ],
  },
]);
function RouteError() {
  const error = useRouteError();
  if (isRouteErrorResponse(error) && error.status === 404) {
    return <main className="desk desk-narrow">
      <h1>페이지를 찾을 수 없습니다</h1>
      <Link className="desk-action" to="/">홈으로 돌아가기</Link>
    </main>;
  }
  return <main className="desk desk-narrow">
    <h1>화면을 불러오지 못했습니다</h1>
    <p role="alert">새 버전이 배포되었거나 연결이 끊겼을 수 있습니다. 새로고침 후 다시 시도해 주세요.</p>
    <button className="desk-action" onClick={() => window.location.reload()}>새로고침</button>
  </main>;
}

async function studioEditor() {
  return { Component: (await import("./pages/StudioEditor")).default };
}
function App() {
  return <AuthProvider><RouterProvider router={router} /></AuthProvider>;
}

export default App;
