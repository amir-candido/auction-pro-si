import test from 'node:test';
import assert from 'node:assert/strict';
import { loadSampleCatalogue } from '../src/ui/demo.ts';

test('sample catalogue exposes its auction for browsing', async () => {
  const catalogue = await loadSampleCatalogue();
  assert.equal(catalogue.status, 'ready');
  assert.equal(catalogue.auctions[0]?.title, 'The Spring Collection');
});

test('sample auction and lot details can be browsed and unknown lots are not found', async () => {
  const { loadSampleAuction, loadSampleLot } = await import('../src/ui/demo.ts');
  const detail = await loadSampleAuction('spring-collection');
  assert.equal(detail.status, 'ready');
  assert.ok(detail.lots.length > 0);
  const first = await loadSampleLot('spring-collection', detail.lots[0].lotId);
  assert.equal(first.status, 'ready');
  assert.equal((await loadSampleLot('spring-collection', 'missing')).status, 'not-found');
});
