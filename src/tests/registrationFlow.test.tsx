import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ApiError } from '../api/httpClient';
import * as mentorsApi from '../api/mentors';
import * as leetcodeApi from '../api/leetcode';
import * as menteesApi from '../api/mentees';
import { MentorProvider } from '../context/MentorContext';
import { RegistrationProvider } from '../context/RegistrationContext';
import { RegisterFormPage } from '../pages/RegisterFormPage';
import { RegisterLandingPage } from '../pages/RegisterLandingPage';
import { SuccessPage } from '../pages/SuccessPage';

function renderFlow(initialEntry = '/T001') {
  return render(
    <MentorProvider>
      <RegistrationProvider>
        <MemoryRouter initialEntries={[initialEntry]}>
          <Routes>
            <Route path="/register/form" element={<RegisterFormPage />} />
            <Route path="/success" element={<SuccessPage />} />
            <Route path="/:id" element={<RegisterLandingPage />} />
          </Routes>
        </MemoryRouter>
      </RegistrationProvider>
    </MentorProvider>,
  );
}

async function uploadValidPng(container: HTMLElement) {
  const input = container.querySelector('input[type="file"]') as HTMLInputElement;
  const validPng = new File(
    [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
    'avatar.png',
    { type: 'image/png' },
  );
  fireEvent.change(input, { target: { files: [validPng] } });
}

async function fillSteps1To3(
  user: ReturnType<typeof userEvent.setup>,
  container: HTMLElement,
  usn = '1JS24IS043',
) {
  await user.click(await screen.findByRole('button', { name: 'Confirm & Continue' }));
  await uploadValidPng(container);
  await user.type(screen.getByLabelText('Full Name'), 'Ananya Rao');
  await user.type(screen.getByLabelText('USN'), usn);
  await user.type(screen.getByLabelText('Email'), `${usn.toLowerCase()}@jssateb.ac.in`);
  await user.type(screen.getByLabelText('Mobile'), '9876543210');
  await user.type(screen.getByLabelText('Residential Address'), '24 Lake Road, Bengaluru');
  await user.click(screen.getByRole('button', { name: 'Next' }));

  await user.selectOptions(screen.getByLabelText('Department'), 'Computer Science & Engineering');
  await user.click(screen.getByRole('radio', { name: '3' }));
  await user.click(screen.getByRole('radio', { name: 'Sem 5' }));
  await user.type(screen.getByLabelText('Number of Backlogs'), '0');
  await user.click(screen.getByRole('button', { name: 'Next' }));

  await user.type(screen.getByLabelText('LeetCode profile'), 'ananya_rao');
  await user.click(screen.getByRole('button', { name: 'Verify' }));
  await screen.findByText('VERIFIED — Public profile found.');
  await user.click(screen.getByRole('button', { name: 'Next' }));
}

describe('End-to-end registration flow, refresh, and error states', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    if (!URL.createObjectURL) {
      URL.createObjectURL = vi.fn(() => 'blob:http://localhost/mock-photo');
    } else {
      vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:http://localhost/mock-photo');
    }
    if (!URL.revokeObjectURL) {
      URL.revokeObjectURL = vi.fn();
    } else {
      vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    }
  });

  it('re-validates mentor and shows privacy banner on direct visit/refresh to /register/form?mentor=T001', async () => {
    vi.spyOn(mentorsApi, 'getMentor').mockResolvedValue({
      id: 'T001',
      name: 'Dr. Meera Sharma',
      department: 'Computer Science & Engineering',
    });

    renderFlow('/register/form?mentor=T001');

    expect(
      await screen.findByText(
        'Your entered details were cleared to protect your privacy. Please start again.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Personal details' })).toBeInTheDocument();
  });

  it('shows Mentor not found when /register/form has no mentor param', () => {
    renderFlow('/register/form');
    expect(screen.getByText('Mentor not found')).toBeInTheDocument();
  });

  it('shows retryable offline/server error screens on /:id landing when network or server fails', async () => {
    const spy = vi
      .spyOn(mentorsApi, 'getMentor')
      .mockRejectedValueOnce(new ApiError('NETWORK_ERROR'))
      .mockRejectedValueOnce(new ApiError('SERVER_ERROR', 500))
      .mockResolvedValueOnce({
        id: 'T001',
        name: 'Dr. Meera Sharma',
        department: 'Computer Science & Engineering',
      });

    renderFlow('/T001');

    expect(await screen.findByText('You appear to be offline')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('Something went wrong')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText("You're registering under")).toBeInTheDocument();
    expect(spy).toHaveBeenCalledTimes(3);
  });

  it('runs happy path Steps 1-4 -> consent -> submit -> success with zero browser storage writes', async () => {
    const localSpy = vi.spyOn(Storage.prototype, 'setItem');
    const cookieSpy = vi.spyOn(document, 'cookie', 'set');

    vi.spyOn(mentorsApi, 'getMentor').mockResolvedValue({
      id: 'T001',
      name: 'Dr. Meera Sharma',
      department: 'Computer Science & Engineering',
    });
    vi.spyOn(leetcodeApi, 'verifyLeetCode').mockResolvedValue({
      username: 'ananya_rao',
      total: 42,
      easy: 25,
      medium: 14,
      hard: 3,
      lastSynced: '2026-12-10T00:00:00.000Z',
    });
    const submitSpy = vi.spyOn(menteesApi, 'registerMentee').mockImplementation(
      () =>
        new Promise((resolve) =>
          setTimeout(
            () =>
              resolve({
                menteeId: 'MNT-123456',
                reference: 'CMP-2026-123456',
                createdAt: '2026-12-10T00:00:00.000Z',
              }),
            40,
          ),
        ),
    );

    const user = userEvent.setup();
    const { container } = renderFlow('/T001');

    await fillSteps1To3(user, container);

    expect(await screen.findByText('Review your registration')).toBeInTheDocument();
    const submitBtn = screen.getByRole('button', { name: 'Submit registration' });
    expect(submitBtn).toBeDisabled();

    await user.click(screen.getByRole('checkbox'));
    expect(submitBtn).toBeEnabled();
    await user.dblClick(submitBtn);

    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledTimes(1);
    });
    expect(submitSpy).toHaveBeenCalledWith(expect.objectContaining({ mentorId: 'T001' }));

    expect(await screen.findByText("You're registered!")).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back' })).toHaveAttribute('href', '/T001');
    expect(screen.getByText(/Ananya Rao \(1JS24IS043\)/)).toBeInTheDocument();
    expect(screen.getByText(/Computer Science & Engineering · Year 3/)).toBeInTheDocument();
    expect(screen.getByText(/Reference: CMP-2026-123456/)).toBeInTheDocument();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:http://localhost/mock-photo');
    expect(localSpy).not.toHaveBeenCalled();
    expect(cookieSpy).not.toHaveBeenCalled();
  });

  it('handles NETWORK_ERROR, TIMEOUT, RATE_LIMITED, and VALIDATION_ERROR with server fields', async () => {
    vi.spyOn(mentorsApi, 'getMentor').mockResolvedValue({
      id: 'T001',
      name: 'Dr. Meera Sharma',
      department: 'Computer Science & Engineering',
    });
    vi.spyOn(leetcodeApi, 'verifyLeetCode').mockResolvedValue({
      username: 'ananya_rao',
      total: 42,
      easy: 25,
      medium: 14,
      hard: 3,
      lastSynced: '2026-12-10T00:00:00.000Z',
    });
    vi.spyOn(menteesApi, 'registerMentee')
      .mockRejectedValueOnce(new ApiError('NETWORK_ERROR'))
      .mockRejectedValueOnce(new ApiError('TIMEOUT'))
      .mockRejectedValueOnce(new ApiError('RATE_LIMITED', 429))
      .mockRejectedValueOnce(
        new ApiError('VALIDATION_ERROR', 422, {
          photo: 'Photo format not accepted by server.',
          usn: 'USN rejected by server.',
        }),
      );

    const user = userEvent.setup();
    const { container } = renderFlow('/T001');
    await fillSteps1To3(user, container);

    await user.click(screen.getByRole('checkbox'));
    const submitBtn = screen.getByRole('button', { name: 'Submit registration' });

    await user.click(submitBtn);
    expect(
      await screen.findByText('You appear to be offline. Check your connection and try again.'),
    ).toBeInTheDocument();

    await user.click(submitBtn);
    expect(await screen.findByText('The request timed out. Please try again.')).toBeInTheDocument();

    await user.click(submitBtn);
    expect(
      await screen.findByText('Too many attempts. Please wait a moment and try again.'),
    ).toBeInTheDocument();

    await user.click(submitBtn);
    expect(await screen.findByText('Photo format not accepted by server.')).toBeInTheDocument();
    expect(screen.getByText('USN rejected by server.')).toBeInTheDocument();
    expect(screen.getByLabelText('USN')).toHaveFocus();
  });

  it('shows XJSXXXXXXX placeholder, validates USN and JSSATEB email dynamically, and shows 409 duplicate USN on Step 1', async () => {
    vi.spyOn(mentorsApi, 'getMentor').mockResolvedValue({
      id: 'T001',
      name: 'Dr. Meera Sharma',
      department: 'Computer Science & Engineering',
    });
    vi.spyOn(leetcodeApi, 'verifyLeetCode').mockResolvedValue({
      username: 'ananya_rao',
      total: 42,
      easy: 25,
      medium: 14,
      hard: 3,
      lastSynced: '2026-12-10T00:00:00.000Z',
    });
    vi.spyOn(menteesApi, 'registerMentee').mockRejectedValueOnce(
      new ApiError('DUPLICATE_USN', 409, { usn: 'This USN is already registered.' }),
    );

    const user = userEvent.setup();
    const { container } = renderFlow('/T001');

    await screen.findByText('Dr. Meera Sharma');
    await user.click(screen.getByRole('button', { name: 'Confirm & Continue' }));

    const usnInput = screen.getByLabelText('USN');
    const emailInput = screen.getByLabelText('Email');
    expect(usnInput).toHaveAttribute('placeholder', 'XJSXXXXXXX');

    // Invalid USN shows red border and message
    await user.type(usnInput, '1RV24IS043');
    await user.tab();
    expect(
      await screen.findByText('Enter a valid 10-character USN (format: XJSXXXXXXX).'),
    ).toBeInTheDocument();
    expect(usnInput.className).toContain('border-error');

    // Fix USN to lowercase valid format -> clears USN error
    await user.clear(usnInput);
    await user.type(usnInput, '1js24is043');
    await user.tab();
    await waitFor(() =>
      expect(
        screen.queryByText('Enter a valid 10-character USN (format: XJSXXXXXXX).'),
      ).not.toBeInTheDocument(),
    );

    // Personal Gmail email rejected with exact message and red border
    await user.type(emailInput, 'student@gmail.com');
    await user.tab();
    expect(
      await screen.findByText('Use your JSSATEB college email: 1JS24IS043@jssateb.ac.in.'),
    ).toBeInTheDocument();
    expect(emailInput.className).toContain('border-error');

    // Matching college email clears error
    await user.clear(emailInput);
    await user.type(emailInput, '1js24is043@jssateb.ac.in');
    await waitFor(() =>
      expect(
        screen.queryByText('Use your JSSATEB college email: 1JS24IS043@jssateb.ac.in.'),
      ).not.toBeInTheDocument(),
    );

    // Complete full flow and trigger 409 DUPLICATE_USN
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(
      fileInput,
      new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], 'photo.jpg', { type: 'image/jpeg' }),
    );
    await user.type(screen.getByLabelText('Full Name'), 'Ananya Rao');
    await user.type(screen.getByLabelText('Mobile'), '9876543210');
    await user.type(screen.getByLabelText('Residential Address'), '24 Lake Road, Bengaluru 560001');
    await user.click(screen.getByRole('button', { name: 'Next' }));

    await user.selectOptions(screen.getByLabelText('Department'), 'Computer Science & Engineering');
    await user.click(screen.getByRole('radio', { name: '3' }));
    await user.click(screen.getByRole('radio', { name: 'Sem 5' }));
    await user.type(screen.getByLabelText('Number of Backlogs'), '0');
    await user.click(screen.getByRole('button', { name: 'Next' }));

    await user.type(screen.getByLabelText('LeetCode profile'), 'ananya_rao');
    await user.click(screen.getByRole('button', { name: 'Verify' }));
    await screen.findByText('VERIFIED — Public profile found.');
    await user.click(screen.getByRole('button', { name: 'Next' }));

    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Submit registration' }));

    expect(await screen.findByText('This USN is already registered.')).toBeInTheDocument();
    expect(screen.getByLabelText('USN').className).toContain('border-error');
  });
});
