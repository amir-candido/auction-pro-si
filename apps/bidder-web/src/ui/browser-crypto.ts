// The shared module imports randomUUID for other paths; use the browser's secure implementation.
export const randomUUID = (): `${string}-${string}-${string}-${string}-${string}` =>
  crypto.randomUUID();
