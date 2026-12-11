/** Largest declared payload treated as a length field; captured length-framed replies reach 43 bytes. */
const MAX_LENGTH_FRAMED_PAYLOAD = 64

/**
 * Returns the index of the 0xF7 that ends the AH-Net frame at the start of
 * `buffer` (which begins with 0xF0), or -1 when more data is needed.
 *
 * Frames end with 0xF7, but a binary value inside a frame (for example the low
 * byte of a fader level) can also be 0xF7. Captured replies of the form
 * F0 00 0x <handle> <property> <length:2> <payload> F7 declare their payload
 * length at bytes 9-10, so when that length is small and lands exactly on an
 * 0xF7, it marks the real end. Other frames (such as scene-directory names,
 * whose bytes 9-10 are not a length) keep the original first-0xF7 rule.
 */
export function ahNetFrameEnd(buffer: Buffer): number {
	const firstEnd = buffer.indexOf(0xf7, 1)
	if (buffer.length < 11 || buffer[0] !== 0xf0 || buffer[1] !== 0x00) return firstEnd

	const declaredLength = buffer.readUInt16BE(9)
	if (declaredLength > MAX_LENGTH_FRAMED_PAYLOAD) return firstEnd
	const lengthEnd = 11 + declaredLength
	// The first 0xF7 already agrees with the length, or comes after it (not length-framed).
	if (firstEnd === lengthEnd || firstEnd > lengthEnd) return firstEnd
	// A new frame starting right after the first 0xF7 means that 0xF7 really ended this one.
	const next = buffer[firstEnd + 1]
	if (firstEnd >= 0 && (next === 0xf0 || next === 0xe0)) return firstEnd
	if (buffer.length <= lengthEnd) return -1 // wait for the rest of this frame
	return buffer[lengthEnd] === 0xf7 ? lengthEnd : firstEnd
}
