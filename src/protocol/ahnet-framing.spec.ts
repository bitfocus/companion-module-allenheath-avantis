import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { ahNetFrameEnd } from './ahnet-framing.js'
import { parseInputFaderUpdate } from './fader-sync.js'

const hex = (text: string): Buffer => Buffer.from(text.replace(/\s/g, ''), 'hex')
// Captured Input 31 fader update (value 0x6D4A), and the same frame with a level whose low byte is 0xF7.
const captured = hex('f0 00 03 20 1e 00 28 10 00 00 02 6d 4a f7')
const lowByteF7 = hex('f0 00 03 20 1e 00 28 10 00 00 02 7d f7 f7')

void describe('AH-Net frame boundaries', () => {
	void it('ends a normal frame at its 0xF7', () => {
		assert.equal(ahNetFrameEnd(captured), 13)
		assert.equal(ahNetFrameEnd(Buffer.concat([captured, captured])), 13)
	})

	void it('does not cut a frame at a 0xF7 inside a fader value', () => {
		const stream = Buffer.concat([lowByteF7, captured])
		const end = ahNetFrameEnd(stream)
		assert.equal(end, 13)
		const update = parseInputFaderUpdate(stream.subarray(0, end + 1), new Map([[0x201e, 31]]))
		assert.equal(update?.ahNetValue, 0x7df7)
	})

	void it('waits for the rest of a frame that is cut short at an inner 0xF7', () => {
		assert.equal(ahNetFrameEnd(lowByteF7.subarray(0, 13)), -1)
		assert.equal(ahNetFrameEnd(captured.subarray(0, 9)), -1)
	})

	void it('keeps the first-0xF7 rule for scene-directory names, whose bytes 9-10 are not a length', () => {
		const name = hex('f0 00 02 00 0a 00 0c 00 02 01 48 53 74 61 72 74 00 ff ff ff ff f7')
		assert.equal(ahNetFrameEnd(name), name.length - 1)
		assert.equal(ahNetFrameEnd(Buffer.concat([name, captured])), name.length - 1)
	})

	void it('keeps the first-0xF7 rule for short and unrelated frames', () => {
		assert.equal(ahNetFrameEnd(hex('f0 00 01 00 f7')), 4)
		assert.equal(ahNetFrameEnd(hex('f0 01 02 03 04 05 06 07 08 00 01 f7 aa f7')), 11)
	})

	void it('does not merge two frames when a non-length frame is followed by another frame', () => {
		// Bytes 9-10 read as a small "length" (0x0010), but the frame really ends at its first 0xF7.
		const odd = hex('f0 00 02 00 0a 00 0c 00 02 00 10 41 42 f7')
		const stream = Buffer.concat([odd, captured])
		assert.equal(ahNetFrameEnd(stream), odd.length - 1)
		assert.equal(ahNetFrameEnd(Buffer.concat([odd, hex('e0 00 04')])), odd.length - 1)
	})
})
