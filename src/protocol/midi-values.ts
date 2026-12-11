/**
 * Converts an action option to a MIDI data byte (0-127), or throws a RangeError.
 * Without this check, a missing or malformed value would be written as byte 0
 * (for example a fader at -inf or a send turned off) instead of being refused.
 */
export function midiDataByte(value: unknown, label: string, max = 0x7f): number {
	const text = typeof value === 'string' ? value.trim() : value
	// Saved buttons hold decimal numbers or text; "0x6B"-style text was also accepted before.
	const numeric =
		typeof text === 'number' ? text : typeof text === 'string' && /^(\d+|0x[0-9a-f]+)$/i.test(text) ? Number(text) : NaN
	if (!Number.isInteger(numeric) || numeric < 0 || numeric > max) {
		throw new RangeError(`${label} must be a whole number from 0 to ${max} (got ${JSON.stringify(value)})`)
	}
	return numeric
}

/** Returns the zero-based MIDI channel offset for a configured base channel 1-12, or throws. */
export function midiBaseOffset(midiBase: unknown): number {
	const base = Number(midiBase ?? 1)
	if (!Number.isInteger(base) || base < 1 || base > 12) {
		throw new RangeError(`MIDI Base Channel must be a whole number from 1 to 12 (got ${JSON.stringify(midiBase)})`)
	}
	return base - 1
}
