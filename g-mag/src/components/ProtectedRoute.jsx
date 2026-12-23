import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";

export default function ProtectedRoute({ children }) {
  const { reporter, loading, authError } = useAuth();
  const { pathname } = useLocation();
  if (loading) return <main className="desk-status" role="status">로그인 확인 중…</main>;
  if (!reporter || reporter.must_change_password) {
    return <Navigate to="/login" replace state={{ from: pathname }} />;
  }
  return <>
    {authError && <div className="container alert alert-warning mt-3" role="alert">
      기자 계정을 일시적으로 확인할 수 없습니다. 네트워크 연결을 확인해 주세요.
    </div>}
    {children || <Outlet key={reporter.id} />}
  </>;
}
