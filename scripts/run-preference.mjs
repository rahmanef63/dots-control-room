// This helper only builds a request. The host decides what actually runs.
// Pass a capability list for the chosen model, ordered from lowest to highest.
export function runPreference(availableEfforts) {
  if (!Array.isArray(availableEfforts)) return {};
  const options = availableEfforts.filter(e => typeof e === 'string' && /^[a-z][a-z0-9_-]{0,23}$/i.test(e));
  const value = options.find(e => e.toLowerCase() === 'max') ?? options.at(-1);
  return value ? { reasoning_effort: value } : {};
}
