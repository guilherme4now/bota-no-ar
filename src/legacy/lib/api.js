import { supabase } from './supabase';

async function authorizedFetch(functionName, path, options = {}) {
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData?.session?.access_token;
  if (!token) throw new Error('Unauthorized');

  const url = `/api/public/fn/${functionName}${path}`;
  const headers = {
    'Authorization': `Bearer ${token}`,
    'Content-Type': 'application/json',
  };

  return fetch(url, {
    ...options,
    headers: { ...headers, ...(options.headers || {}) },
  });
}

export function apiFetch(path, options = {}) {
  return authorizedFetch('atentai-api', path, options);
}

export function evolutionApiFetch(path, options = {}) {
  return authorizedFetch('evolution-api', path, options);
}

export function nfseApiFetch(path, options = {}) {
  return authorizedFetch('nfse-api', path, options);
}
