import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { AuthProvider } from "@/contexts/AuthContext";
import ProtectedRoute from "@/components/ProtectedRoute";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import Landing from "./pages/Landing";
import Auth from "./pages/Auth";
import ProfileSetup from "./pages/ProfileSetup";
import Profile from "./pages/Profile";
import Dashboard from "./pages/Dashboard";
import ResumeReview from "./pages/ResumeReview";
import Admin from "./pages/Admin";
import Invite from "./pages/Invite";
import Start from "./pages/Start";
import ProHub from "./pages/pro/ProHub";
import ResumeStrengthen from "./pages/pro/ResumeStrengthen";
import EssayWorkspace from "./pages/pro/EssayWorkspace";
import Privacy from "./pages/Privacy";
import Terms from "./pages/Terms";
import ResetPassword from "./pages/ResetPassword";
import Unsubscribe from "./pages/Unsubscribe";
import NotFound from "./pages/NotFound";
import { useAuth } from "@/contexts/AuthContext";
import { isPreview } from "@/lib/preview";
import { schoolPageBySlug, type SchoolPage } from "@/lib/schoolPages";
import { useAnalyticsIdentity } from "@/hooks/useAnalyticsIdentity";

const queryClient = new QueryClient();

function LandingRoute({ schoolPage }: { schoolPage?: SchoolPage }) {
  const { user, loading, userRole, isOwner } = useAuth();
  const location = useLocation();
  // Owner normally lands on /console, but ?preview=1 lets them view their
  // own landing page (and the public match teaser) signed in, consistent
  // with ProtectedRoute studentPreview. Grants nothing to non-owners:
  // they see the public landing either way.
  const ownerPreview = isOwner && userRole === "admin" && isPreview(location.search);
  if (!loading && user && isOwner && userRole === "admin" && !ownerPreview) return <Navigate to="/console" replace />;
  return <Landing schoolPage={schoolPage} />;
}

// Per-school doors into the same Landing (owner-preview behavior
// identical). Four literal routes below — the school list is closed.
function SchoolLandingRoute({ slug }: { slug: string }) {
  const page = schoolPageBySlug(slug);
  if (!page) return <Navigate to="/" replace />;
  return <LandingRoute schoolPage={page} />;
}

function AnalyticsIdentity() {
  useAnalyticsIdentity();
  return null;
}

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <AuthProvider>
          <AnalyticsIdentity />
          <ErrorBoundary>
            <Routes>
              <Route path="/" element={<LandingRoute />} />
              <Route path="/morehouse" element={<SchoolLandingRoute slug="morehouse" />} />
              <Route path="/spelman" element={<SchoolLandingRoute slug="spelman" />} />
              <Route path="/clark-atlanta" element={<SchoolLandingRoute slug="clark-atlanta" />} />
              <Route path="/morris-brown" element={<SchoolLandingRoute slug="morris-brown" />} />
              <Route path="/auth" element={<Auth />} />
              <Route path="/invite/:code" element={<Invite />} />
              {/* QR codes on flyers and posts point here, so this path must keep working. */}
              <Route path="/start" element={<Start />} />
              <Route path="/privacy" element={<Privacy />} />
              <Route path="/terms" element={<Terms />} />
              {/* Public on purpose: a recovery session must reach this form
                  before ProtectedRoute/owner redirects can move it. */}
              <Route path="/reset-password" element={<ResetPassword />} />
              {/* Public on purpose: opened from emails, usually signed out. */}
              <Route path="/unsubscribe" element={<Unsubscribe />} />
              <Route path="/profile-setup" element={
                <ProtectedRoute>
                  <ProfileSetup />
                </ProtectedRoute>
              } />
              <Route path="/profile" element={
                <ProtectedRoute>
                  <Profile />
                </ProtectedRoute>
              } />
              <Route path="/dashboard" element={
                <ProtectedRoute>
                  <Dashboard />
                </ProtectedRoute>
              } />
              <Route path="/resume-review" element={
                <ProtectedRoute>
                  <ResumeReview />
                </ProtectedRoute>
              } />
              <Route path="/pro" element={
                <ProtectedRoute>
                  <ProHub />
                </ProtectedRoute>
              } />
              <Route path="/pro/resume/:scholarshipId" element={
                <ProtectedRoute>
                  <ResumeStrengthen />
                </ProtectedRoute>
              } />
              <Route path="/pro/essays/:essayId" element={
                <ProtectedRoute>
                  <EssayWorkspace />
                </ProtectedRoute>
              } />
              <Route path="/console" element={
                <ProtectedRoute ownerOnly>
                  <Admin />
                </ProtectedRoute>
              } />
              <Route path="/admin" element={<Navigate to="/console" replace />} />
              <Route path="/login" element={<Navigate to="/auth?mode=signin" replace />} />
              <Route path="/signin" element={<Navigate to="/auth?mode=signin" replace />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </ErrorBoundary>
        </AuthProvider>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;