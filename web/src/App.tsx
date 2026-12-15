import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "./lib/auth";
import Layout from "./components/Layout";
import Login from "./pages/Login";
import Pay from "./pages/Pay";
import Dashboard from "./pages/Dashboard";
import Families from "./pages/Families";
import Bachelors from "./pages/Bachelors";
import Contributions from "./pages/Contributions";
import Fund from "./pages/Fund";
import Trips from "./pages/Trips";
import TripDetails from "./pages/TripDetails";
import Notifications from "./pages/Notifications";
import Reports from "./pages/Report";
import Settings from "./pages/Settings";

function Protected({ children }: { children: React.ReactNode }) {
  const { session, loading } = useAuth();
  if (loading) return <p className="p-8 text-slate-500">Loading...</p>;
  if (!session) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route
            element={
              <Protected>
                <Layout />
              </Protected>
            }
          >
            <Route path="/pay" element={<Pay />} />
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/families" element={<Families />} />
            <Route path="/bachelors" element={<Bachelors />} />
            <Route path="/contributions" element={<Contributions />} />
            <Route path="/fund" element={<Fund />} />
            <Route path="/trips" element={<Trips />} />
            <Route path="/trips/:id" element={<TripDetails />} />
            <Route path="/notifications" element={<Notifications />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/settings" element={<Settings />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}