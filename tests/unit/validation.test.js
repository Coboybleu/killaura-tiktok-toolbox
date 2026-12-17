import test from 'node:test';
import assert from 'node:assert/strict';
import {
  controlActionSchema,
  simulateSchema,
  validatePayload,
  escapeHtml
} from '../../server/socket/validation.js';

test('controlActionSchema enforces strict whitelist', () => {
  assert.equal(validatePayload(controlActionSchema, { action: 'tts:skip' }).ok, true);
  assert.equal(validatePayload(controlActionSchema, { action: 'game:kill_switch' }).ok, true);
  assert.equal(validatePayload(controlActionSchema, { action: 'rm -rf /' }).ok, false);
  assert.equal(validatePayload(controlActionSchema, { action: 'eval:code' }).ok, false);
});

test('simulateSchema validates event types and bounds', () => {
  assert.equal(validatePayload(simulateSchema, { type: 'gift', data: { giftName: 'Donut', coins: 30 } }).ok, true);
  assert.equal(validatePayload(simulateSchema, { type: 'unknown', data: {} }).ok, false);
  assert.equal(validatePayload(simulateSchema, { type: 'gift', data: { coins: -5 } }).ok, false);
});

test('escapeHtml neutralizes script tags', () => {
  const safe = escapeHtml('<script>alert("xss")</script>');
  assert.equal(safe.includes('<script>'), false);
  assert.equal(safe, '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
});
