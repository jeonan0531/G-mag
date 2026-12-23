import { Link, Outlet } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import ProtectedRoute from "./ProtectedRoute";

export default function AdminRoute() {
  const { reporter } = useAuth();
  return <ProtectedRoute>
    {reporter?.role === "admin" && reporter.is_active
      ? <Outlet key={reporter.id} />
      : <main className="desk desk-narrow">
        <h1>운영진 권한이 필요합니다</h1>
        <Link className="desk-action" to="/studio">스튜디오로 돌아가기</Link>
      </main>}
  </ProtectedRoute>;
}
