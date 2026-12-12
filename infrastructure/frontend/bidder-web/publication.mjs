// Express the publication sequence separately from the AWS CLI adapter. `remote`
// supplies upload, invalidation and read operations, allowing the same order and
// failure behavior to be exercised locally with controlled test doubles.
export async function publish(artifact, remote) {
  // Upload immutable assets first so the new HTML can reference files that exist.
  // Keep old assets available for browsers still using an earlier entry document.
  for (const asset of artifact.assets) await remote.put(asset, 'public, max-age=31536000, immutable');
  // Entry and version are mutable. A failure between these writes can leave a
  // partially updated preview; a rejected promise reports failure, not rollback.
  await remote.put('index.html', 'no-cache, no-store, must-revalidate');
  await remote.put('version.json', 'no-cache, no-store, must-revalidate');
  // Wait for invalidation before checking the public distribution's responses.
  const invalidation = await remote.invalidate();
  await remote.wait(invalidation);
  // Compare actual bytes rather than relying on a version marker alone. Checking
  // assets as well also detects files that are missing or differ from the artifact.
  if (!artifact.entry.equals(await remote.get('index.html'))) throw new Error('Deployed entry does not match the artifact');
  if (!artifact.marker.equals(await remote.get('version.json'))) throw new Error('Deployed version marker does not match the artifact');
  for (const asset of artifact.assets) await remote.verifyAsset(asset);
}
