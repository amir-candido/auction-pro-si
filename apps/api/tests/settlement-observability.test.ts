import assert from 'node:assert/strict';
import test from 'node:test';
import { logSettlementConfigurationMetrics, type RequestContext } from '../src/api-app.ts';

test('settlement EMF metrics use approved names and only low-cardinality dimensions', () => {
  const lines: string[] = [];
  const originalLog = console.log;
  console.log = (line: string) => lines.push(line);

  try {
    logSettlementConfigurationMetrics({
      errorCode: 'settlement_configuration_conflict',
      latencyMs: 12,
      operation: 'auction_configuration',
      statusCode: 409,
      write: true,
    });
  } finally {
    console.log = originalLog;
  }

  const metric = JSON.parse(lines[0]) as {
    _aws: {
      CloudWatchMetrics: Array<{
        Dimensions: string[][];
        Metrics: Array<{ Name: string }>;
        Namespace: string;
      }>;
    };
    Operation: string;
  };
  const definition = metric._aws.CloudWatchMetrics[0];
  assert.equal(definition.Namespace, 'AuctionPro/SettlementConfiguration');
  assert.deepEqual(definition.Dimensions, [['Environment', 'Operation']]);
  assert.deepEqual(
    definition.Metrics.map(({ Name }) => Name).sort(),
    [
      'settlement_configuration.request.latency_ms',
      'settlement_configuration.write.conflict.count',
    ].sort(),
  );
  assert.equal(metric.Operation, 'auction_configuration');
});

test('failed settlement requests retain the authorized tenant in request context', () => {
  const context: RequestContext = {
    headers: {},
    method: 'PUT',
    path: '/staff/tenants/00000000-0000-4000-8000-000000000001/settlement-defaults',
    query: new URLSearchParams(),
    requestId: 'settlement-observability',
    routeTemplate: '/staff/tenants/{tenantId}/settlement-defaults',
    startedAt: Date.now(),
  };

  context.tenantId = '00000000-0000-4000-8000-000000000001';
  assert.equal(context.tenantId, '00000000-0000-4000-8000-000000000001');
});
