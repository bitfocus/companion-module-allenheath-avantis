import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { midiBaseOffset, midiDataByte } from './midi-values.js'

void describe('MIDI value checks', () => {
	void it('accepts whole numbers and numeric text within range', () => {
		assert.equal(midiDataByte(0, 'Level'), 0)
		assert.equal(midiDataByte(127, 'Level'), 127)
		assert.equal(midiDataByte('107', 'Level'), 107)
		assert.equal(midiDataByte(' 12 ', 'Channel'), 12)
		assert.equal(midiDataByte('0x6B', 'Level'), 107)
		assert.equal(midiDataByte(19, 'Level', 19), 19)
	})

	void it('refuses missing, malformed and out-of-range values instead of sending 0', () => {
		for (const value of [undefined, null, '', 'abc', '12abc', NaN, -1, 128, 2.5, '-1', [], {}]) {
			assert.throws(() => midiDataByte(value, 'Level'), RangeError, JSON.stringify(value) ?? String(undefined))
		}
		assert.throws(() => midiDataByte(20, 'Level', 19), /0 to 19/)
	})

	void it('accepts base channels 1-12 only', () => {
		assert.equal(midiBaseOffset(1), 0)
		assert.equal(midiBaseOffset(12), 11)
		assert.equal(midiBaseOffset(undefined), 0)
		for (const value of [0, 13, 16, 2.5, 'x', NaN]) assert.throws(() => midiBaseOffset(value), RangeError)
	})
})
