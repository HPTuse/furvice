// Remembers a card someone tried to save while signed out, so it can be saved as soon
// as they are back from signing in.
const KEY = 'furvice_pending_card';

export function rememberCard(token) {
  try {
    window.sessionStorage.setItem(KEY, token);
  } catch {
    // the visitor can still press Save again after signing in
  }
}

export function takeRememberedCard(token) {
  try {
    if (window.sessionStorage.getItem(KEY) !== token) return false;
    window.sessionStorage.removeItem(KEY);
    return true;
  } catch {
    return false;
  }
}
