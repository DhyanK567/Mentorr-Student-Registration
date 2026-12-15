import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ErrorBoundary } from '../components/ui';
import { MentorProvider } from '../context/MentorContext';
import { RegistrationProvider } from '../context/RegistrationContext';
import { NotFoundPage } from '../pages/NotFoundPage';
import { RegisterFormPage } from '../pages/RegisterFormPage';
import { RegisterLandingPage } from '../pages/RegisterLandingPage';
import { StartPage } from '../pages/StartPage';
import { SuccessPage } from '../pages/SuccessPage';

function Bomb(): never {
  throw new Error('Unexpected render crash');
}

function renderWithProviders(initialEntry: string) {
  return render(
    <ErrorBoundary>
      <MentorProvider>
        <RegistrationProvider>
          <MemoryRouter initialEntries={[initialEntry]}>
            <Routes>
              <Route
                path="/"
                element={
                  <div>
                    <h1>Campus Mentorship Program</h1>
                    <p>Scan the QR code provided by your faculty mentor.</p>
                  </div>
                }
              />
              <Route path="/register" element={<RegisterLandingPage />} />
              <Route path="/register/form" element={<RegisterFormPage />} />
              <Route path="/success" element={<SuccessPage />} />
              <Route path="/boom" element={<Bomb />} />
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </MemoryRouter>
        </RegistrationProvider>
      </MentorProvider>
    </ErrorBoundary>,
  );
}

describe('Route guards, 404, /, and ErrorBoundary', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('renders StartPage on / with no DevHomePage or Developer Tools', async () => {
    vi.stubEnv('DEV', true);
    vi.resetModules();
    window.history.pushState({}, '', '/');
    const { App } = await import('../App');
    render(<App />);
    expect(await screen.findByText("Scan your mentor's QR code")).toBeInTheDocument();
    expect(screen.queryByText(/Developer Tools/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Open Camera/i })).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('renders StartPage on / when DEV is false with no dev tools, /dev links, or mock IDs', async () => {
    vi.stubEnv('DEV', false);
    vi.resetModules();
    window.history.pushState({}, '', '/');
    const { App } = await import('../App');
    render(<App />);
    expect(await screen.findByText("Scan your mentor's QR code")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Ask your teacher for their registration QR code, then scan it with your phone's camera to begin.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Open Camera/i })).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.queryByText(/Developer Tools/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Open valid QR link/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/T001/)).not.toBeInTheDocument();
    expect(screen.queryByText(/\/dev\/components/)).not.toBeInTheDocument();
  });

  it('renders neutral start page on / without redirect loop', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<StartPage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText("Scan your mentor's QR code")).toBeInTheDocument();
  });

  it('shows Invalid state when /register has no mentor parameter', () => {
    renderWithProviders('/register');
    expect(screen.getByText("This QR link isn't valid")).toBeInTheDocument();
  });

  it('shows Invalid state immediately for unsafe mentor query format', () => {
    renderWithProviders('/register?mentor=%3Cscript%3E');
    expect(screen.getByText("This QR link isn't valid")).toBeInTheDocument();
  });

  it('redirects /register/form to /register when no mentor is confirmed', () => {
    renderWithProviders('/register/form');
    expect(screen.getByText("This QR link isn't valid")).toBeInTheDocument();
  });

  it('redirects /success to /register when no submission result exists', () => {
    renderWithProviders('/success');
    expect(screen.getByText("This QR link isn't valid")).toBeInTheDocument();
  });

  it('renders the 404 page for unknown routes', () => {
    renderWithProviders('/unknown/route');
    expect(screen.getByText('404 · PAGE NOT FOUND')).toBeInTheDocument();
    expect(screen.getByText("We couldn't find that page")).toBeInTheDocument();
  });

  it('catches render errors in ErrorBoundary without exposing stack traces', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    renderWithProviders('/boom');
    expect(screen.getByText('Unable to load this page')).toBeInTheDocument();
    expect(screen.queryByText('Unexpected render crash')).not.toBeInTheDocument();
    spy.mockRestore();
  });
});
