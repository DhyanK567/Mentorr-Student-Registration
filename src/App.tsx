import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { ErrorBoundary } from './components/ui';
import { MentorProvider } from './context/MentorContext';
import { RegistrationProvider } from './context/RegistrationContext';
import { NotFoundPage } from './pages/NotFoundPage';
import { RegisterFormPage } from './pages/RegisterFormPage';
import { RegisterLandingPage } from './pages/RegisterLandingPage';
import { StartPage } from './pages/StartPage';
import { SuccessPage } from './pages/SuccessPage';

const DevComponentsPage = import.meta.env.DEV
  ? lazy(() =>
      import('./pages/DevComponentsPage').then((m) => ({ default: m.DevComponentsPage })),
    )
  : null;

export function App() {
  return (
    <ErrorBoundary>
      <MentorProvider>
        <RegistrationProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/" element={<StartPage />} />
              <Route path="/register" element={<RegisterLandingPage />} />
              <Route path="/register/form" element={<RegisterFormPage />} />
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
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </BrowserRouter>
        </RegistrationProvider>
      </MentorProvider>
    </ErrorBoundary>
  );
}

export default App;
