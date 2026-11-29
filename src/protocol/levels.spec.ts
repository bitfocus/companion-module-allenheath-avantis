import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
	adjustLevel,
	clampLevel,
	dbToLevel,
	formatLevel,
	LEVEL_DOCUMENTED_FINITE_MIN,
	LEVEL_MAX,
	LEVEL_MIN,
	LEVEL_UNITY,
	levelToDb,
} from './levels.js'

void describe('Avantis level law', () => {
	void it('matches the published reference table anchors', () => {
		const anchors: Array<[number, number]> = [
			[0x7f, 10],
			[0x75, 5],
			[0x6b, 0],
			[0x61, -5],
			[0x57, -10],
			[0x4d, -15],
			[0x43, -20],
			[0x39, -25],
			[0x2f, -30],
			[0x25, -35],
			[0x1b, -40],
			[0x11, -45],
		]

		for (const [level, db] of anchors) {
			assert.equal(levelToDb(level), db, `level 0x${level.toString(16)}`)
			assert.equal(dbToLevel(db), level, `${db} dB`)
		}

		assert.equal(levelToDb(0x00), null)
		assert.equal(formatLevel(0x00), '-inf dB')
		assert.equal(LEVEL_DOCUMENTED_FINITE_MIN, 0x11)
	})

	void it('interpolates half-dB bytes between published rows', () => {
		// Inferred from the linear law; the published table has no 0x56 row.
		assert.equal(formatLevel(0x56), '-10.5 dB')
		assert.equal(levelToDb(0x07), -50)
		assert.equal(dbToLevel(-50), 0x07)
	})

	void it('clamps to the level byte range', () => {
		assert.equal(clampLevel(-10), LEVEL_MIN)
		assert.equal(clampLevel(1000), LEVEL_MAX)
		assert.equal(clampLevel(0x6b), LEVEL_UNITY)
	})

	void it('moves relative to the current level and honours the window', () => {
		assert.equal(adjustLevel(0x6b, 1, LEVEL_MIN, LEVEL_MAX), 0x6d)
		assert.equal(adjustLevel(0x6b, -1, LEVEL_MIN, LEVEL_MAX), 0x69)
		assert.equal(adjustLevel(0x6b, 0.5, LEVEL_MIN, LEVEL_MAX), 0x6c)
		assert.equal(adjustLevel(0x7f, 1, LEVEL_MIN, LEVEL_MAX), LEVEL_MAX)
		assert.equal(adjustLevel(0x00, -1, LEVEL_MIN, LEVEL_MAX), LEVEL_MIN)
		assert.equal(adjustLevel(0x6b, 6, LEVEL_MIN, 0x6b), 0x6b)
		assert.equal(adjustLevel(0x43, -6, 0x43, LEVEL_MAX), 0x43)
	})

	void it('applies ten one-dB steps as ten dB', () => {
		let level = 0x6b
		for (let index = 0; index < 10; index++) {
			level = adjustLevel(level, 1, LEVEL_MIN, LEVEL_MAX)
		}
		assert.equal(level, dbToLevel(10))
	})
})
