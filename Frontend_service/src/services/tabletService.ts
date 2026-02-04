import axios, { AxiosError } from 'axios';
import type { ApiError } from '../types/account';

const API_URL = import.meta.env.VITE_ACCOUNT_API || 'http://localhost:3001';

// Tablet-specific API instance with admin JWT authentication
const tabletApi = axios.create({
  baseURL: API_URL,
  withCredentials: true,
});

// Inject device secret or tokens on every request
tabletApi.interceptors.request.use((config) => {
  // Priority 1: Device secret (for tablet operations)
  const deviceSecret = localStorage.getItem('device_secret');
  if (deviceSecret) {
    config.headers['X-Device-Secret'] = deviceSecret;
    return config;
  }

  // Priority 2: Admin token (for initial setup before device secret fetched)
  const adminToken = localStorage.getItem('tablet_admin_token');
  if (adminToken) {
    config.headers.Authorization = `Bearer ${adminToken}`;
    return config;
  }

  // Priority 3: Resident token (shouldn't be used for tablet API, but fallback)
  const residentToken = localStorage.getItem('resident_token');
  if (residentToken) {
    config.headers.Authorization = `Bearer ${residentToken}`;
  }

  return config;
});

// Response interceptor for token refresh
tabletApi.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    // Don't try to refresh if we're already calling the refresh endpoint
    if (
      error.response?.status === 401 &&
      !originalRequest._retry &&
      originalRequest.url !== '/api/auth/refresh'
    ) {
      const hasDeviceSecret = !!localStorage.getItem('device_secret');

      // If using device secret and got 401, don't retry - device secret is wrong
      if (hasDeviceSecret) {
        clearDeviceSecret();
        clearTabletConfig();
        clearResidentSession();
        window.location.href = '/resident';
        return Promise.reject(error);
      }

      // If using JWT, try refresh
      originalRequest._retry = true;
      try {
        const { data } = await tabletApi.post<{ token: string }>('/api/auth/refresh');
        localStorage.setItem('resident_token', data.token);
        originalRequest.headers.Authorization = `Bearer ${data.token}`;
        return tabletApi(originalRequest);
      } catch {
        clearResidentSession();
        window.location.href = '/resident';
        return Promise.reject(error);
      }
    }

    return Promise.reject(error);
  }
);

function handleError(err: unknown): never {
  if (err instanceof AxiosError && err.response?.data?.error) {
    const apiError = err.response.data as ApiError;
    const error = new Error(apiError.error.message) as Error & { code?: string };
    error.code = apiError.error.code;
    throw error;
  }
  throw err;
}

// Types for tablet endpoints
export interface TabletUser {
  id: string;
  username: string;
}

export interface TabletSessionResponse {
  tabletId: string;
  unitId: string;
  loggedInUsers: TabletUser[];
}

export interface PinVerifyResponse {
  token: string;
  user: {
    id: string;
    username: string;
    unitId: string | null;
  };
}

export interface AdminLoginResponse {
  token: string;
  user: {
    id: string;
    username: string;
    role: string;
  };
}

// Admin login for tablet access
export async function adminLogin(username: string, password: string): Promise<AdminLoginResponse> {
  try {
    const { data } = await axios.post<AdminLoginResponse>(
      `${API_URL}/api/auth/login`,
      { username, password }
    );
    return data;
  } catch (err) {
    return handleError(err);
  }
}

// Get logged-in users for this tablet (requires admin JWT)
export async function getTabletSessions(tabletId: string): Promise<TabletSessionResponse> {
  try {
    const { data } = await tabletApi.get<TabletSessionResponse>(
      `/api/tablets/${tabletId}/sessions`
    );
    return data;
  } catch (err) {
    return handleError(err);
  }
}

// Verify resident PIN (requires admin JWT)
export async function verifyPin(
  tabletId: string,
  userId: string,
  pin: string
): Promise<PinVerifyResponse> {
  try {
    const { data } = await tabletApi.post<PinVerifyResponse>(
      `/api/tablets/${tabletId}/verify-pin`,
      { userId, pin }
    );
    return data;
  } catch (err) {
    return handleError(err);
  }
}

// Refresh the resident's access token
export async function refreshResidentToken(): Promise<{ token: string }> {
  try {
    const { data } = await tabletApi.post<{ token: string }>('/api/auth/refresh');
    return data;
  } catch (err) {
    return handleError(err);
  }
}

// Get tablet config including device secret (admin only)
export async function fetchTabletConfig(tabletId: string): Promise<{ tabletId: string; unitId: string; deviceSecret: string }> {
  try {
    const { data } = await tabletApi.get<{ tabletId: string; unitId: string; deviceSecret: string }>(
      `/api/tablets/${tabletId}/config`
    );
    return data;
  } catch (err) {
    return handleError(err);
  }
}

// Configuration helpers - stores admin token for tablet access
export interface TabletConfig {
  tabletId: string;
  adminToken: string;
  adminUsername: string;
}

export function getTabletConfig(): TabletConfig | null {
  const tabletId = localStorage.getItem('tablet_id');
  const adminToken = localStorage.getItem('tablet_admin_token');
  const adminUsername = localStorage.getItem('tablet_admin_username');

  if (!tabletId || !adminToken) {
    return null;
  }

  return { tabletId, adminToken, adminUsername: adminUsername || '' };
}

export function setTabletConfig(tabletId: string, adminToken: string, adminUsername: string): void {
  localStorage.setItem('tablet_id', tabletId);
  localStorage.setItem('tablet_admin_token', adminToken);
  localStorage.setItem('tablet_admin_username', adminUsername);
}

export function clearTabletConfig(): void {
  localStorage.removeItem('tablet_id');
  localStorage.removeItem('tablet_admin_token');
  localStorage.removeItem('tablet_admin_username');
}

export function getResidentSession(): { token: string; user: TabletUser } | null {
  const token = localStorage.getItem('resident_token');
  const userStr = localStorage.getItem('resident_user');

  if (!token || !userStr) {
    return null;
  }

  try {
    const user = JSON.parse(userStr) as TabletUser;
    return { token, user };
  } catch {
    return null;
  }
}

export function setResidentSession(token: string, user: TabletUser): void {
  localStorage.setItem('resident_token', token);
  localStorage.setItem('resident_user', JSON.stringify(user));
}

export function clearResidentSession(): void {
  localStorage.removeItem('resident_token');
  localStorage.removeItem('resident_user');
}

// Device secret management
export function getDeviceSecret(): string | null {
  return localStorage.getItem('device_secret');
}

export function setDeviceSecret(secret: string): void {
  localStorage.setItem('device_secret', secret);
}

export function clearDeviceSecret(): void {
  localStorage.removeItem('device_secret');
}
