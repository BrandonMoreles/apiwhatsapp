import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeMxPhone } from '../src/phone.js';

test('normaliza formatos mexicanos comunes', () => {
  for (const v of ['5512345678', '+52 55 1234 5678', '525512345678', '5215512345678', '+521 55 1234-5678', '0445512345678', '0052 5512345678']) {
    assert.equal(normalizeMxPhone(v), '525512345678', v);
  }
});

test('rechaza números inválidos', () => {
  for (const v of ['12345', '+1 555 123 4567', '520512345678', 'abc', '']) {
    assert.equal(normalizeMxPhone(v), null, v);
  }
});
