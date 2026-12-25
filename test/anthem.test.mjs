import test from 'node:test';
import assert from 'node:assert/strict';
import {SONG, CHORDS, BAR, DURATION, createAnthem} from '../anthem.js';

test('the anthem score is well formed', () => {
  assert.equal(SONG.length, 34);
  assert.equal(DURATION, SONG.length * BAR);
  for (const [i, bar] of SONG.entries()) {
    assert.ok(CHORDS[bar.chord], 'bar ' + i + ' uses a known chord');
    for (const [note, beat, length] of bar.lead || []) {
      assert.ok(note >= 60 && note <= 96, 'bar ' + i + ' melody stays in range');
      assert.ok(beat >= 0 && beat + length <= 4, 'bar ' + i + ' melody fits the bar');
    }
  }
});

test('the drop lands on the seventh bar, where the opening sequence expects it', () => {
  assert.ok(SONG[6].impact && SONG[6].kick);
  assert.ok(Math.abs(6 * BAR - 14.4) < 1e-9);
});

test('without Web Audio the player reports itself unavailable and does nothing', () => {
  const anthem = createAnthem();
  assert.equal(anthem.available, false);
  anthem.play();
  assert.equal(anthem.playing, false);
  assert.equal(anthem.progress, 0);
});
