import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
	buildGlobalTempoPeriodMessage,
	buildGlobalTempoBpmMessage,
	globalTempoDisplayBpm,
	buildGlobalTempoSyncMessages,
	GLOBAL_TEMPO_MAX_BPM,
	GLOBAL_TEMPO_MIN_BPM,
	GLOBAL_TEMPO_RESET_MS,
	globalTempoPeriodToBpm,
	parseGlobalTempoFrame,
} from './global-tempo.js'

void describe('Avantis AH-Net Global Tap Tempo', () => {
	void it('encodes the captured 46.3 BPM period exactly', () => {
		assert.equal(buildGlobalTempoPeriodMessage(1295).toString('hex'), 'f0000100380f0d10000002050ff7')
		assert.equal(Number(globalTempoPeriodToBpm(1295).toFixed(1)), 46.3)
	})

	void it('uses production-safe limits and a reset timeout', () => {
		assert.equal(GLOBAL_TEMPO_MIN_BPM, 20)
		assert.equal(GLOBAL_TEMPO_MAX_BPM, 300)
		assert.equal(GLOBAL_TEMPO_RESET_MS, 3000)
		assert.throws(() => buildGlobalTempoPeriodMessage(199), RangeError)
		assert.throws(() => buildGlobalTempoPeriodMessage(3001), RangeError)
	})

	void it('sets BPM and parses the captured Director initial value', () => {
		const set = buildGlobalTempoBpmMessage(120)
		assert.equal(set.periodMs, 500)
		assert.equal(set.actualBpm, 120)
		assert.equal(set.message.toString('hex'), 'f0000100380f0d1000000201f4f7')
		assert.deepEqual(
			buildGlobalTempoSyncMessages().map((message) => message.toString('hex')),
			['f00001003800030006000a00000f0d100010000001f7', 'f0000100380f0d00080000f7'],
		)
		assert.equal(parseGlobalTempoFrame(Buffer.from('f000020f0d0038100000020412f7', 'hex')), 1042)
		assert.equal(parseGlobalTempoFrame(Buffer.from('f000040f0d00381000000202d7f7', 'hex')), 727)
	})

	void it('sends a period the console shows as the requested whole BPM', () => {
		// The console shows BPM with the fraction dropped; 73 BPM used to send 822 ms (72.99, shown as 72).
		assert.equal(buildGlobalTempoBpmMessage(73).periodMs, 821)
		assert.equal(buildGlobalTempoBpmMessage(120).periodMs, 500)
		for (let bpm = 20; bpm <= 244; bpm++) {
			const { actualBpm } = buildGlobalTempoBpmMessage(bpm)
			assert.equal(Math.floor(actualBpm + 1e-9), bpm, `${bpm} BPM`)
		}
		for (let bpm = 245; bpm <= 300; bpm++) {
			assert.ok(Math.abs(buildGlobalTempoBpmMessage(bpm).actualBpm - bpm) < 1, `${bpm} BPM stays within 1`)
		}
		assert.equal(buildGlobalTempoBpmMessage(72.5).periodMs, Math.round(60000 / 72.5))
	})

	void it('treats a value a hair off a whole number as that number', () => {
		// 67 used to send 896 ms (66.96 BPM, shown as 66).
		for (const value of [67, 66.99, 67.0000001, 66.96]) {
			assert.equal(buildGlobalTempoBpmMessage(value).periodMs, 895, String(value))
		}
		assert.equal(buildGlobalTempoBpmMessage(66.9).periodMs, Math.round(60000 / 66.9))
	})

	void it('shows BPM the way the console does, dropping extra decimals', () => {
		assert.equal(globalTempoDisplayBpm(60000 / 895), 67)
		assert.equal(globalTempoDisplayBpm(60000 / 666), 90)
		assert.equal(globalTempoDisplayBpm(60000 / 896), 66.9)
		assert.equal(globalTempoDisplayBpm(120), 120)
	})
})
