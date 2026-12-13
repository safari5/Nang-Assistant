import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeRmsLevel,
  float32ToPcm16Base64,
  pcm16Base64ToFloat32,
  resampleFloat32,
} from './liveAudioMath.ts';

test('float32ToPcm16Base64 and pcm16Base64ToFloat32 round-trip within 16-bit precision', () => {
  const input = new Float32Array([-1.5, -0.5, 0, 0.5, 1.5]);
  const encoded = float32ToPcm16Base64(input);
  const decoded = pcm16Base64ToFloat32(encoded);

  assert.equal(decoded.length, 5);
  assert.ok(Math.abs(decoded[0] - -1.0) < 0.001);
  assert.ok(Math.abs(decoded[1] - -0.5) < 0.001);
  assert.equal(decoded[2], 0);
  assert.ok(Math.abs(decoded[3] - 0.5) < 0.001);
  assert.ok(Math.abs(decoded[4] - 1.0) < 0.001);
});

test('resampleFloat32 downsamples 48kHz to 16kHz cleanly', () => {
  const input = new Float32Array(480);
  for (let i = 0; i < input.length; i++) {
    input[i] = Math.sin((i / 480) * Math.PI * 2);
  }
  const resampled = resampleFloat32(input, 48000, 16000);
  assert.equal(resampled.length, 160);
  assert.ok(Math.abs(resampled[0]) < 0.001);
  assert.ok(Math.abs(resampled[40] - 1) < 0.02);
});

test('computeRmsLevel returns bounded signal strength', () => {
  assert.equal(computeRmsLevel(new Float32Array(0)), 0);
  assert.equal(computeRmsLevel(new Float32Array([0, 0, 0])), 0);
  const loud = computeRmsLevel(new Float32Array([0.8, -0.8, 0.8, -0.8]));
  assert.equal(loud, 1);
});
