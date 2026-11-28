import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LoginPage } from '../components/LoginPage';
import { RegisterPage } from '../components/RegisterPage';

vi.mock('@/app/providers/AuthProvider', () => ({
  useAuth: () => ({
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
    isAuthenticated: false,
    isAdmin: false,
    loading: false,
    profile: null,
    session: null,
  }),
}));

vi.mock('@/app/providers/BrandingProvider', () => ({
  useBranding: () => ({
    branding: {
      app_name: 'LOOP CHAT',
      welcome_title: 'LOOP CHAT',
      welcome_subtitle: 'Private, minimal, real-time messaging.',
      default_theme: 'dark',
      primary_color: '#FAFAFA',
      accent_color: '#D4D4D8',
      bg_color: '#050505',
      surface_color: '#0C0C0E',
    },
    loading: false,
    refreshBranding: vi.fn(),
  }),
}));

describe('Auth pages', () => {
  it('shows validation error on empty login submit', () => {
    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: /continue/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/enter both your username and password/i);
  });

  it('validates password mismatch on register', () => {
    render(
      <MemoryRouter>
        <RegisterPage />
      </MemoryRouter>
    );

    fireEvent.change(screen.getByLabelText(/^username$/i), { target: { value: 'valid_user' } });
    fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'password123' } });
    fireEvent.change(screen.getByLabelText(/confirm password/i), { target: { value: 'password999' } });
    fireEvent.click(screen.getByRole('button', { name: /create account/i }));

    expect(screen.getByRole('alert')).toHaveTextContent(/passwords do not match/i);
  });
});

