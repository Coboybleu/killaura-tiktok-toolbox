import test from 'node:test';
import assert from 'node:assert/strict';
import { EventBus, SCHEMA_VERSION } from '../../server/eventBus.js';

test('EventBus isolates throwing handlers and delivers to healthy handlers', () => {
  const bus = new EventBus();
  const received = [];

  bus.on('test:event', () => { throw new Error('boom'); }, 'BrokenModule');
  bus.on('test:event', (ev) => { received.push(ev); }, 'HealthyModule');

  const env = bus.emit('test:event', { hello: 'world' });
  assert.equal(env.v, SCHEMA_VERSION);
  assert.equal(received.length, 1);
  assert.equal(received[0].hello, 'world');
  assert.equal(bus.getStats().errors, 1);
});
