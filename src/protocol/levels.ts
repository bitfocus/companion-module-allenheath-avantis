/**
 * Avantis level helpers.
 *
 * The MIDI level byte used by both the NRPN fader messages and the SysEx send
 * level messages runs 0x00 (-inf) to 0x7F (+10 dB).  The published reference
 * table lists 0x6B as unity, 0x75 as +5 dB and 0x57 as -10 dB, so above the
 * -inf point the law is linear at two level units per dB.
 *
 * The table's lowest finite row is 0x11 (-45 dB); 0x00 is -inf.  Values below
 * 0x11 are not listed in the published table, so treating them as a linear
 * continuation (0x07 = -50 dB) is an inference rather than a documented fact.
 */

export const LEVEL_MIN = 0x00
export const LEVEL_MAX = 0x7f
export const LEVEL_UNITY = 0x6b

/** Lowest finite level the published reference table names: -45 dB. */
export const LEVEL_DOCUMENTED_FINITE_MIN = 0x11

const UNITS_PER_DB = 2

/** Convert a level byte to dB, or null for -inf. */
export function levelToDb(level: number): number | null {
	if (level <= LEVEL_MIN) {
		return null
	}

	return (level - LEVEL_UNITY) / UNITS_PER_DB
}

/** Convert dB to the nearest level byte. */
export function dbToLevel(db: number): number {
	return clampLevel(Math.round(db * UNITS_PER_DB) + LEVEL_UNITY)
}

/** Format a level byte the way the fader table labels it, e.g. `+3.5 dB`, `0 dB`, `-inf dB`. */
export function formatLevel(level: number): string {
	const db = levelToDb(level)
	if (db === null) {
		return '-inf dB'
	}

	const rounded = Math.round(db * 10) / 10
	return `${rounded > 0 ? '+' : ''}${rounded} dB`
}

export function clampLevel(level: number): number {
	return Math.max(LEVEL_MIN, Math.min(LEVEL_MAX, Math.round(level)))
}

/**
 * Move a level by a number of dB, clamped to the supplied window.
 *
 * The window is applied after the move so a dial can be limited to a sane
 * working range without the caller having to think about level bytes.
 */
export function adjustLevel(current: number, deltaDb: number, minLevel: number, maxLevel: number): number {
	const low = clampLevel(Math.min(minLevel, maxLevel))
	const high = clampLevel(Math.max(minLevel, maxLevel))
	const moved = clampLevel(current) + Math.round(deltaDb * UNITS_PER_DB)

	return Math.max(low, Math.min(high, clampLevel(moved)))
}
