
import { lazy, Suspense } from 'react';
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useSearchParams,
} from 'react-router-dom';

import { ErrorBoundary } from './components/ui';
import { MentorProvider } from './context/MentorContext';
import { RegistrationProvider } from './context/RegistrationContext';
import { NotFoundPage } from './pages/NotFoundPage';
import { RegisterFormPage } from './pages/RegisterFormPage';
import { RegisterLandingPage } from './pages/RegisterLandingPage';
import { SuccessPage } from './pages/SuccessPage';

const DevComponentsPage = import.meta.env.DEV
  ? lazy(() =>
      import('./pages/DevComponentsPage').then((m) => ({
        default: m.DevComponentsPage,
      })),
    )
  : null;

// Supports the existing QR URL: /register?mentor=1
function RegisterQueryRedirect() {
  const [searchParams] = useSearchParams();
  const mentorId = searchParams.get('mentor')?.trim();

  if (!mentorId) {
    return <Navigate to="/" replace />;
  }

  // The existing RegisterLandingPage reads the mentor ID from /:id
  return <Navigate to={`/${encodeURIComponent(mentorId)}`} replace />;
}

// Simple homepage for the application
function HomePage() {
  return (
    <main className="min-h-screen flex items-center justify-center bg-canvas px-5 py-10 text-ink">
      <div className="w-full max-w-lg rounded-card border border-border bg-surface p-8 text-center shadow-card">
        <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-xl bg-primary">
          <span className="text-2xl font-bold text-white">M</span>
        </div>

        <h1 className="mb-3 text-2xl font-bold">
          Mentee Registration
        </h1>

        <p className="mb-6 text-sm leading-relaxed text-muted">
          Welcome to the Campus Mentorship Program.
          Please scan your mentor's QR code to begin your registration
          and verify your mentor details.
        </p>

        <p className="text-xs text-muted">
          Your registration is connected to your verified mentor.
        </p>
      </div>
    </main>
  );
}

export function App() {
  return (
    <ErrorBoundary>
      <MentorProvider>
        <RegistrationProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/" element={<HomePage />} />

              <Route
                path="/register"
                element={<RegisterQueryRedirect />}
              />

              <Route
                path="/register/form"
                element={<RegisterFormPage />}
              />

              <Route path="/success" element={<SuccessPage />} />

              {DevComponentsPage && (
                <Route
                  path="/dev/components"
                  element={
                    <Suspense fallback={null}>
                      <DevComponentsPage />
                    </Suspense>
                  }
                />
              )}

              {/* Existing mentor ID route */}
              <Route
                path="/:id"
                element={<RegisterLandingPage />}
              />

              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </BrowserRouter>
        </RegistrationProvider>
      </MentorProvider>
    </ErrorBoundary>
  );
}

export default App;
