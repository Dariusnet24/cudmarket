import { apiUrl, getAccessToken } from './api';

export async function openProtectedFile(path: string) {
  const response = await fetch(apiUrl(path), {
    headers: getAccessToken() ? { Authorization: `Bearer ${getAccessToken()}` } : {},
    credentials: 'include',
  });
  if (!response.ok) throw new Error('No se pudo abrir el archivo');
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  window.open(url, '_blank', 'noopener,noreferrer');
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export async function protectedBlobUrl(path: string): Promise<string> {
  const response = await fetch(apiUrl(path), {
    headers: getAccessToken() ? { Authorization: `Bearer ${getAccessToken()}` } : {},
    credentials: 'include',
  });
  if (!response.ok) throw new Error('No se pudo cargar el archivo');
  const blob = await response.blob();
  return URL.createObjectURL(blob);
}
