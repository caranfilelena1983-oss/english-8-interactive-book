// Pure helpers of the audio player. Run: node --test site/tests/
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../js/player/audio-player.js');

test('formatTime -> m:ss', () => {
  assert.equal(P.formatTime(0), '0:00');
  assert.equal(P.formatTime(5.9), '0:05');
  assert.equal(P.formatTime(65), '1:05');
  assert.equal(P.formatTime(600), '10:00');
  assert.equal(P.formatTime(NaN), '0:00');
  assert.equal(P.formatTime(Infinity), '0:00');
  assert.equal(P.formatTime(-3), '0:00');
  assert.equal(P.formatTime(undefined), '0:00');
});

test('transcriptOf joins segments with blank lines, speaker prefixed', () => {
  assert.equal(P.transcriptOf({ transcript: 'A\n\nTom: B' }), 'A\n\nTom: B');
  assert.equal(P.transcriptOf({ segments: [{ text: 'Hi.' }, { speaker: 'Ann', text: 'Yo.' }] }), 'Hi.\n\nAnn: Yo.');
  assert.equal(P.transcriptOf(null), '');
  assert.equal(P.transcriptOf({}), '');
});

test('isWord, clampVolume, normSpeed', () => {
  assert.equal(P.isWord({ word: true }), true);
  assert.equal(P.isWord({}), false);
  assert.equal(P.isWord(undefined), false);
  assert.equal(P.clampVolume(2), 1);
  assert.equal(P.clampVolume(-1), 0);
  assert.equal(P.clampVolume('x'), 1);
  assert.equal(P.normSpeed(1.25), 1.25);
  assert.equal(P.normSpeed(3), 1);
  assert.equal(P.normSpeed(undefined), 1);
});

test('isBenignPlayError: AbortError and NotAllowedError only', () => {
  assert.equal(P.isBenignPlayError({ name: 'AbortError' }), true);
  assert.equal(P.isBenignPlayError({ name: 'NotAllowedError' }), true);
  assert.equal(P.isBenignPlayError({ name: 'NotSupportedError' }), false);
  assert.equal(P.isBenignPlayError(new Error('x')), false);
  assert.equal(P.isBenignPlayError(null), false);
  assert.equal(P.isBenignPlayError(undefined), false);
});

test('cueAt: cue with start <= t < end, else null', () => {
  const cues = [{ start: 0.5, end: 2 }, { start: 3, end: 4, text: 'b' }];
  assert.equal(P.cueAt(cues, 1.5), cues[0]);
  assert.equal(P.cueAt(cues, 0.5), cues[0]);
  assert.equal(P.cueAt(cues, 2), null);
  assert.equal(P.cueAt(cues, 2.5), null);
  assert.equal(P.cueAt(cues, 3.5), cues[1]);
  assert.equal(P.cueAt(cues, 0.1), null);
  assert.equal(P.cueAt([], 1), null);
  assert.equal(P.cueAt(undefined, 1), null);
  assert.equal(P.cueAt(cues, NaN), null);
});

test('captionText prefixes the speaker', () => {
  assert.equal(P.captionText({ text: 'Hi.' }), 'Hi.');
  assert.equal(P.captionText({ text: 'Hi.', speaker: 'Tom' }), 'Tom: Hi.');
  assert.equal(P.captionText(null), '');
});
