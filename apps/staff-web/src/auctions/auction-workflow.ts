export async function writeThenRefresh<T, U>(
  write: () => Promise<T>,
  refresh: () => Promise<U>,
): Promise<{ result: T; refresh: { status: 'loaded'; value: U } | { status: 'failed' } }> {
  const result = await write();
  try {
    return { result, refresh: { status: 'loaded', value: await refresh() } };
  } catch {
    return { result, refresh: { status: 'failed' } };
  }
}
