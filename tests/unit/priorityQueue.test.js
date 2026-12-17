import test from 'node:test';
import assert from 'node:assert/strict';
import { PriorityQueue, PRIORITIES } from '../../server/queue/priorityQueue.js';
import { QueueWatchdog } from '../../server/queue/watchdog.js';

test('PriorityQueue processes VIP items before Normal items and respects maxSize', async () => {
  const order = [];
  const q = new PriorityQueue('test', {
    maxSize: 2,
    onProcess: async (item) => {
      order.push(item.data.name);
      await new Promise((r) => setTimeout(r, 15));
    }
  });

  q.pause();
  q.enqueue({ name: 'normal-1' }, PRIORITIES.NORMAL);
  q.enqueue({ name: 'low-1' }, PRIORITIES.LOW);
  // Queue full (maxSize=2); VIP should evict low-1
  q.enqueue({ name: 'vip-1' }, PRIORITIES.VIP);
  q.resume();

  await new Promise((r) => setTimeout(r, 80));
  assert.deepEqual(order, ['vip-1', 'normal-1']);
  assert.equal(q.getState().dropped, 1);
});

test('QueueWatchdog recovers stuck queue item', async () => {
  const q = new PriorityQueue('stuck', {
    onProcess: () => new Promise(() => {}) // never resolves
  });
  const wd = new QueueWatchdog(20);
  wd.watch(q, 40);
  wd.start();

  q.enqueue({ name: 'hang' }, PRIORITIES.NORMAL);
  await new Promise((r) => setTimeout(r, 120));
  wd.stop();

  assert.ok(wd.getStats().recoveries >= 1);
  assert.equal(q.getState().current, null);
});
