// Hold the session Bearer token in memory only (never in localStorage/sessionStorage).
let memoryToken: string | null = null;

export function getAuthToken(): string | null {
  return memoryToken;
}

export function setAuthToken(token: string | null) {
  memoryToken = token;
}
