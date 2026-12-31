import test from 'node:test';
import assert from 'node:assert/strict';
import { clampFloatingPosition, parseClipboardHex } from './floatingPanel';

test('clampFloatingPosition keeps panel within workspace margins', () => {
  assert.deepEqual(
    clampFloatingPosition({
      x: -40,
      y: -25,
      width: 240,
      height: 320,
      boundsWidth: 1000,
      boundsHeight: 800,
      margin: 12,
    }),
    { x: 12, y: 12 },
  );

  assert.deepEqual(
    clampFloatingPosition({
      x: 950,
      y: 780,
      width: 240,
      height: 320,
      boundsWidth: 1000,
      boundsHeight: 800,
      margin: 12,
    }),
    { x: 748, y: 468 },
  );

  assert.deepEqual(
    clampFloatingPosition({
      x: 200,
      y: 150,
      width: 240,
      height: 320,
      boundsWidth: 1000,
      boundsHeight: 800,
      margin: 12,
    }),
    { x: 200, y: 150 },
  );
});

test('clampFloatingPosition handles tight containers gracefully without negative coordinates', () => {
  assert.deepEqual(
    clampFloatingPosition({
      x: 100,
      y: 100,
      width: 500,
      height: 500,
      boundsWidth: 320,
      boundsHeight: 400,
      margin: 10,
    }),
    { x: 10, y: 10 },
  );
});

test('parseClipboardHex normalizes 3-digit and 6-digit hex strings and rejects invalid input', () => {
  assert.equal(parseClipboardHex('  #84CC16 \n'), '#84cc16');
  assert.equal(parseClipboardHex('FF8800'), '#ff8800');
  assert.equal(parseClipboardHex('#abc'), '#aabbcc');
  assert.equal(parseClipboardHex('0f4'), '#00ff44');
  assert.equal(parseClipboardHex('rgb(10, 20, 30)'), null);
  assert.equal(parseClipboardHex('#12345'), null);
  assert.equal(parseClipboardHex('hello'), null);
  assert.equal(parseClipboardHex(''), null);
});
