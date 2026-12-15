import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ApiError } from '../api/httpClient';
import * as leetcodeApi from '../api/leetcode';
import * as mentorsApi from '../api/mentors';
import { MentorProvider } from '../context/MentorContext';
import { RegistrationProvider } from '../context/RegistrationContext';
import { RegisterFormPage } from '../pages/RegisterFormPage';
import { RegisterLandingPage } from '../pages/RegisterLandingPage';

function renderAtStep3() {
  return render(
    <MentorProvider>
      <RegistrationProvider>
        <MemoryRouter initialEntries={['/register?mentor=T001']}>
          <Routes>
            <Route path="/register" element={<RegisterLandingPage />} />
            <Route path="/register/form" element={<RegisterFormPage />} />
          </Routes>
        </MemoryRouter>
      </RegistrationProvider>
    </MentorProvider>,
  );
}

describe('LeetCode verification UI states (Step 3)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    if (!URL.createObjectURL) {
      URL.createObjectURL = vi.fn(() => 'blob:http://localhost/mock-photo');
    } else {
      vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:http://localhost/mock-photo');
    }
    vi.spyOn(mentorsApi, 'getMentor').mockResolvedValue({
      id: 'T001',
      name: 'Dr. Meera Sharma',
      department: 'Computer Science & Engineering',
    });
  });

  async function navigateToStep3(user: ReturnType<typeof userEvent.setup>) {
    renderAtStep3();
    await screen.findByText('Dr. Meera Sharma');
    await user.click(screen.getByRole('button', { name: /Confirm & Continue/i }));

    // Step 1
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const jpegFile = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])], 'photo.jpg', {
      type: 'image/jpeg',
    });
    await user.upload(fileInput, jpegFile);
    await user.type(screen.getByLabelText(/Full name/i), 'Test Student');
    await user.type(screen.getByLabelText(/USN/i), '1JS24IS043');
    await user.type(screen.getByLabelText(/Email/i), '1js24is043@jssateb.ac.in');
    await user.type(screen.getByLabelText(/Mobile/i), '9876543210');
    await user.type(screen.getByLabelText(/Address/i), '123 Test Street, Bengaluru 560001');
    await user.click(screen.getByRole('button', { name: /^Next$/i }));

    // Step 2
    await user.selectOptions(screen.getByLabelText('Department'), 'Computer Science & Engineering');
    await user.click(screen.getByRole('radio', { name: '3' }));
    await user.click(screen.getByRole('radio', { name: 'Sem 5' }));
    await user.type(screen.getByLabelText('Number of Backlogs'), '0');
    await user.click(screen.getByRole('button', { name: /^Next$/i }));

    await screen.findByText(/STEP 3 OF 4/i);
  }

  it('displays VERIFIED preview with canonical username, link, ranking, stats, and timestamp', async () => {
    vi.spyOn(leetcodeApi, 'verifyLeetCode').mockResolvedValue({
      username: 'lee215',
      total: 719,
      easy: 129,
      medium: 432,
      hard: 158,
      ranking: 95917,
      realName: 'lee',
      lastSynced: '2026-12-15T15:00:00.000Z',
    });

    const user = userEvent.setup();
    await navigateToStep3(user);

    await user.type(screen.getByLabelText(/LeetCode profile/i), 'LEE215');
    await user.click(screen.getByRole('button', { name: /^Verify$/i }));

    expect(await screen.findByText('VERIFIED — Public profile found.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'leetcode.com/u/lee215' })).toHaveAttribute(
      'href',
      'https://leetcode.com/u/lee215',
    );
    expect(screen.getByText('#95,917')).toBeInTheDocument();
    expect(screen.getByText('719')).toBeInTheDocument();
    expect(screen.getByText('129')).toBeInTheDocument();
    expect(screen.getByText('432')).toBeInTheDocument();
    expect(screen.getByText('158')).toBeInTheDocument();
    expect(screen.getByText(/Last verified:/i)).toBeInTheDocument();
  });

  it('displays PROFILE NOT FOUND on 404 and UNABLE TO VERIFY on 503 without marking verified', async () => {
    const spy = vi
      .spyOn(leetcodeApi, 'verifyLeetCode')
      .mockRejectedValueOnce(new ApiError('NOT_FOUND', 404))
      .mockRejectedValueOnce(new ApiError('SERVER_ERROR', 503));

    const user = userEvent.setup();
    await navigateToStep3(user);

    const input = screen.getByLabelText(/LeetCode profile/i);
    await user.type(input, 'missing_user');
    await user.click(screen.getByRole('button', { name: /^Verify$/i }));

    expect(await screen.findByText(/PROFILE NOT FOUND\./i)).toBeInTheDocument();
    expect(screen.queryByText('VERIFIED — Public profile found.')).not.toBeInTheDocument();

    await user.clear(input);
    await user.type(input, 'lee215');
    await user.click(screen.getByRole('button', { name: /^Verify$/i }));

    expect(await screen.findByText('UNABLE TO VERIFY — Try again later.')).toBeInTheDocument();
    expect(screen.queryByText('VERIFIED — Public profile found.')).not.toBeInTheDocument();
    expect(spy).toHaveBeenCalledTimes(2);
  });
});
