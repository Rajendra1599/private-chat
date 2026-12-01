import axios from 'axios';

const API_BASE = import.meta.env.VITE_API_URL || '';

export const OWNER_TOKEN_KEY = 'privchat_owner_jwt';
export const RECIPIENT_TOKEN_KEY = 'privchat_recipient_jwt';

export function createApiClient(role: 'owner' | 'recipient') {
  const client = axios.create({
    baseURL: API_BASE,
    withCredentials: true,
  });

  client.interceptors.request.use((config) => {
    const key = role === 'owner' ? OWNER_TOKEN_KEY : RECIPIENT_TOKEN_KEY;
    const token =
      role === 'owner' ? localStorage.getItem(key) : sessionStorage.getItem(key);
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  });

  return client;
}

export const ownerApi = createApiClient('owner');
export const recipientApi = createApiClient('recipient');
