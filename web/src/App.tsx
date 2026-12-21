import { Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "./auth";
import { configOk } from "./supabase";
import Layout from "./Layout";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import BackboneHome from "./pages/BackboneHome";

export default function App() {
  const { session, loading } = useAuth();

  if (!configOk) {
    return (
      <div className="center-page">
        <div className="card">
          <h1>Opsætning mangler</h1>
          <p>Siden er bygget uden forbindelse til databasen. Tjek miljøfilen på serveren.</p>
        </div>
      </div>
    );
  }
  if (loading) return <div className="center-page muted">Indlæser …</div>;
  if (!session) return <Login />;

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Dashboard />} />
        <Route path="backbone/*" element={<BackboneHome />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
