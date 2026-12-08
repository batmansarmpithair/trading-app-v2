let memoryBearerToken: string | null = null;
let memoryCsrfToken: string | null = null;

export function setApiToken(token: string | null): void {
  memoryBearerToken = token;
}

export function getApiToken(): string | null {
  return memoryBearerToken;
}

export function setCsrfToken(token: string | null): void {
  memoryCsrfToken = token;
}

export function getCsrfToken(): string | null {
  return memoryCsrfToken;
}

export class ApiError extends Error {
  status: number;
  mfaRequired?: boolean;
  constructor(message: string, status: number, mfaRequired?: boolean) {
    super(message);
    this.status = status;
    this.mfaRequired = mfaRequired;
  }
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    body?: unknown;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
  };

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (memoryBearerToken) {
    headers['Authorization'] = `Bearer ${memoryBearerToken}`;
  }
  if (memoryCsrfToken) {
    headers['X-CSRF-Token'] = memoryCsrfToken;
  }

  const res = await fetch(path, {
    method: options.method ?? 'GET',
    credentials: 'include',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  let parsed: unknown = {};
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    parsed = { error: text || 'Invalid server response' };
  }

  if (!res.ok) {
    const errObj = parsed as { error?: string; mfaRequired?: boolean };
    const errMsg = errObj?.error || `Request failed with status ${res.status}`;
    throw new ApiError(errMsg, res.status, Boolean(errObj?.mfaRequired));
  }

  return parsed as T;
}

export async function uploadBinaryMedia<T>(path: string, file: File): Promise<T> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
    'Content-Type': file.type || 'application/octet-stream',
    'X-Media-Mime': file.type || 'application/octet-stream',
    'X-Media-Filename': file.name || 'media-upload',
  };
  if (memoryBearerToken) {
    headers['Authorization'] = `Bearer ${memoryBearerToken}`;
  }
  if (memoryCsrfToken) {
    headers['X-CSRF-Token'] = memoryCsrfToken;
  }

  const res = await fetch(path, {
    method: 'POST',
    credentials: 'include',
    headers,
    body: file,
  });

  const text = await res.text();
  let parsed: unknown = {};
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    parsed = { error: text || 'Upload failed' };
  }
  if (!res.ok) {
    const errMsg =
      (parsed as { error?: string })?.error || `Upload failed (${res.status})`;
    throw new ApiError(errMsg, res.status);
  }
  return parsed as T;
}

export function uploadCommunityMediaWithProgress<T>(
  file: File,
  onProgress?: (pct: number) => void
): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/community/media', true);
    xhr.withCredentials = true;
    xhr.setRequestHeader('X-Requested-With', 'XMLHttpRequest');
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    xhr.setRequestHeader('X-Media-Mime', file.type || 'application/octet-stream');
    xhr.setRequestHeader('X-Media-Filename', file.name || 'chart.png');
    if (memoryBearerToken) {
      xhr.setRequestHeader('Authorization', `Bearer ${memoryBearerToken}`);
    }
    if (memoryCsrfToken) {
      xhr.setRequestHeader('X-CSRF-Token', memoryCsrfToken);
    }

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) {
        onProgress(Math.min(100, Math.round((ev.loaded / ev.total) * 100)));
      }
    };

    xhr.onload = () => {
      let parsed: unknown = {};
      try {
        parsed = xhr.responseText ? JSON.parse(xhr.responseText) : {};
      } catch {
        parsed = { error: xhr.responseText || 'Upload failed' };
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100);
        resolve(parsed as T);
      } else {
        const msg =
          (parsed as { error?: string })?.error || `Upload failed (${xhr.status})`;
        reject(new ApiError(msg, xhr.status));
      }
    };

    xhr.onerror = () => {
      reject(new ApiError('Network error during image upload.', 0));
    };

    xhr.send(file);
  });
}

export async function downloadAuthenticatedFile(
  path: string,
  filename: string
): Promise<void> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (memoryBearerToken) {
    headers['Authorization'] = `Bearer ${memoryBearerToken}`;
  }
  const res = await fetch(path, {
    method: 'GET',
    credentials: 'include',
    headers,
  });
  if (!res.ok) {
    throw new ApiError(`Export failed (${res.status})`, res.status);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
