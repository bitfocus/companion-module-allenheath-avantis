import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import type { AvantisConsoleMixConfiguration } from './console-config-discovery.js'

import {
	INPUT_SEND_BASE_PATH,
	INPUT_SEND_PATH_STRIDE,
	inputSendPathFromConsoleLayout,
	isVerifiedInputSendLayout,
	INPUT_SEND_SYNC_FAMILY,
	INPUT_SEND_SYNC_PARAMETER,
	INPUT_SEND_FIRST_HANDLE,
	INPUT_SEND_LAST_HANDLE,
	inputSendBusTypeFromSoftkeyTarget,
} from './send-level-sync.js'

const layout1: AvantisConsoleMixConfiguration = {
	monoGroups: 10,
	stereoGroups: 0,
	monoFx: 12,
	stereoFx: 0,
	monoAuxes: 10,
	stereoAuxes: 6,
	monoMatrices: 0,
	stereoMatrices: 0,
	mainMode: 'LR',
	stereoPafl: 1,
}

const layout2: AvantisConsoleMixConfiguration = {
	...layout1,
	monoGroups: 8,
	stereoGroups: 1,
	monoFx: 10,
	stereoFx: 1,
	monoAuxes: 8,
	stereoAuxes: 7,
}

const layout3: AvantisConsoleMixConfiguration = {
	...layout2,
	monoGroups: 4,
	monoFx: 6,
}

void describe('input send address synchronization', () => {
	void it('uses the observed base path and input stride', () => {
		assert.equal(INPUT_SEND_BASE_PATH, 0x6f40)
		assert.equal(INPUT_SEND_PATH_STRIDE, 0x38)
	})

	void it('maps original console layout 1', () => {
		assert.equal(inputSendPathFromConsoleLayout(layout1, 1, 'mono_fx', 1), 0x6f4a)
		assert.equal(inputSendPathFromConsoleLayout(layout1, 1, 'mono_fx', 2), 0x6f4b)
		assert.equal(inputSendPathFromConsoleLayout(layout1, 1, 'mono_aux', 1), 0x6f56)
		assert.equal(inputSendPathFromConsoleLayout(layout1, 1, 'mono_aux', 2), 0x6f57)
		assert.equal(inputSendPathFromConsoleLayout(layout1, 1, 'stereo_aux', 1), 0x6f60)
		assert.equal(inputSendPathFromConsoleLayout(layout1, 1, 'stereo_aux', 2), 0x6f62)
	})

	void it('maps alternative console layout 2', () => {
		assert.equal(inputSendPathFromConsoleLayout(layout2, 1, 'mono_fx', 1), 0x6f4a)
		assert.equal(inputSendPathFromConsoleLayout(layout2, 1, 'mono_fx', 10), 0x6f53)
		assert.equal(inputSendPathFromConsoleLayout(layout2, 1, 'stereo_fx', 1), 0x6f54)
		assert.equal(inputSendPathFromConsoleLayout(layout2, 1, 'mono_aux', 1), 0x6f56)
		assert.equal(inputSendPathFromConsoleLayout(layout2, 1, 'mono_aux', 8), 0x6f5d)
		assert.equal(inputSendPathFromConsoleLayout(layout2, 1, 'stereo_aux', 1), 0x6f5e)
		assert.equal(inputSendPathFromConsoleLayout(layout2, 1, 'stereo_aux', 2), 0x6f60)
		assert.equal(inputSendPathFromConsoleLayout(layout2, 1, 'stereo_aux', 7), 0x6f6a)
	})

	void it('maps reduced console layout 3', () => {
		assert.equal(inputSendPathFromConsoleLayout(layout3, 1, 'mono_fx', 1), 0x6f46)
		assert.equal(inputSendPathFromConsoleLayout(layout3, 1, 'mono_fx', 6), 0x6f4b)
		assert.equal(inputSendPathFromConsoleLayout(layout3, 1, 'stereo_fx', 1), 0x6f4c)
		assert.equal(inputSendPathFromConsoleLayout(layout3, 1, 'mono_aux', 1), 0x6f4e)
		assert.equal(inputSendPathFromConsoleLayout(layout3, 1, 'mono_aux', 8), 0x6f55)
		assert.equal(inputSendPathFromConsoleLayout(layout3, 1, 'stereo_aux', 1), 0x6f56)
		assert.equal(inputSendPathFromConsoleLayout(layout3, 1, 'stereo_aux', 7), 0x6f62)
	})

	void it('maps inputs 64, 65 and 96 in layout 1', () => {
		assert.equal(inputSendPathFromConsoleLayout(layout1, 64, 'stereo_aux', 1), 0x7d28)
		assert.equal(inputSendPathFromConsoleLayout(layout1, 65, 'stereo_aux', 1), 0x7d60)
		assert.equal(inputSendPathFromConsoleLayout(layout1, 96, 'stereo_aux', 1), 0x8428)
	})

	void it('maps higher inputs in layout 2', () => {
		assert.equal(inputSendPathFromConsoleLayout(layout2, 62, 'stereo_aux', 1), 0x7cb6)
		assert.equal(inputSendPathFromConsoleLayout(layout2, 65, 'stereo_aux', 1), 0x7d5e)
		assert.equal(inputSendPathFromConsoleLayout(layout2, 96, 'stereo_aux', 1), 0x8426)
	})

	void it('maps all ten diagnostic inputs in layout 3', () => {
		const expected = [
			[1, 0x6f56],
			[2, 0x6f8e],
			[15, 0x7266],
			[62, 0x7cae],
			[63, 0x7ce6],
			[64, 0x7d1e],
			[65, 0x7d56],
			[66, 0x7d8e],
			[80, 0x809e],
			[96, 0x841e],
		]

		for (const [input, path] of expected) {
			assert.equal(inputSendPathFromConsoleLayout(layout3, input, 'stereo_aux', 1), path)
		}
	})

	void it('preserves the input stride across all 96 inputs', () => {
		for (const layout of [layout1, layout2, layout3]) {
			for (let input = 1; input < 96; input++) {
				const current = inputSendPathFromConsoleLayout(layout, input, 'stereo_aux', 1)
				const next = inputSendPathFromConsoleLayout(layout, input + 1, 'stereo_aux', 1)

				assert.ok(current !== undefined)
				assert.ok(next !== undefined)
				assert.equal(next - current, 0x38)
			}
		}
	})

	void it('rejects invalid input numbers', () => {
		for (const input of [-1, 0, 1.5, 97, 128, NaN, Infinity]) {
			assert.equal(inputSendPathFromConsoleLayout(layout1, input, 'stereo_aux', 1), undefined)
		}
	})

	void it('rejects invalid bus numbers', () => {
		for (const bus of [-1, 0, 1.5, 7, NaN, Infinity]) {
			assert.equal(inputSendPathFromConsoleLayout(layout1, 1, 'stereo_aux', bus), undefined)
		}

		assert.equal(inputSendPathFromConsoleLayout(layout1, 1, 'mono_fx', 13), undefined)
		assert.equal(inputSendPathFromConsoleLayout(layout1, 1, 'mono_aux', 11), undefined)
		assert.equal(inputSendPathFromConsoleLayout(layout2, 1, 'stereo_fx', 2), undefined)
	})

	void it('rejects buses that do not exist', () => {
		assert.equal(inputSendPathFromConsoleLayout(layout1, 1, 'stereo_fx', 1), undefined)

		const layout = {
			...layout1,
			monoAuxes: 0,
			stereoAuxes: 0,
		}

		assert.equal(inputSendPathFromConsoleLayout(layout, 1, 'mono_aux', 1), undefined)
		assert.equal(inputSendPathFromConsoleLayout(layout, 1, 'stereo_aux', 1), undefined)
	})

	void it('rejects unverified matrix configurations', () => {
		assert.equal(inputSendPathFromConsoleLayout({ ...layout1, monoMatrices: 1 }, 1, 'stereo_aux', 1), undefined)

		assert.equal(inputSendPathFromConsoleLayout({ ...layout1, stereoMatrices: 1 }, 1, 'stereo_aux', 1), undefined)
	})

	void it('rejects invalid bus configurations', () => {
		for (const count of [-1, 1.5, NaN, Infinity, 100]) {
			assert.equal(inputSendPathFromConsoleLayout({ ...layout1, monoGroups: count }, 1, 'stereo_aux', 1), undefined)
		}
	})
})

void describe('verified input send layouts', () => {
	void it('accepts verified console layout 1', () => {
		assert.equal(isVerifiedInputSendLayout(layout1), true)
	})

	void it('accepts verified console layout 2', () => {
		assert.equal(isVerifiedInputSendLayout(layout2), true)
	})

	void it('accepts verified console layout 3', () => {
		assert.equal(isVerifiedInputSendLayout(layout3), true)
	})

	void it('rejects unverified bus configurations', () => {
		assert.equal(
			isVerifiedInputSendLayout({
				...layout3,
				monoGroups: 5,
			}),
			false,
		)

		assert.equal(
			isVerifiedInputSendLayout({
				...layout3,
				monoAuxes: 6,
			}),
			false,
		)
	})

	void it('rejects unverified matrix configurations', () => {
		for (const layout of [layout1, layout2, layout3]) {
			assert.equal(
				isVerifiedInputSendLayout({
					...layout,
					monoMatrices: 1,
				}),
				false,
			)

			assert.equal(
				isVerifiedInputSendLayout({
					...layout,
					stereoMatrices: 1,
				}),
				false,
			)
		}
	})

	void it('rejects invalid bus counts', () => {
		for (const count of [-1, 1.5, NaN, Infinity, 100]) {
			assert.equal(
				isVerifiedInputSendLayout({
					...layout3,
					monoGroups: count,
				}),
				false,
			)
		}
	})

	void it('keeps address calculation separate from layout verification', () => {
		const layout = {
			...layout3,
			monoGroups: 5,
		}

		assert.equal(isVerifiedInputSendLayout(layout), false)

		assert.equal(inputSendPathFromConsoleLayout(layout, 1, 'stereo_aux', 1), 0x6f57)
	})
})

void describe('input send subscription definitions', () => {
	void it('uses the verified AH-Net family and parameter', () => {
		assert.equal(INPUT_SEND_SYNC_FAMILY, 0x28)
		assert.equal(INPUT_SEND_SYNC_PARAMETER, 0x0001)
	})

	void it('reserves exactly 512 send subscription handles', () => {
		assert.equal(INPUT_SEND_FIRST_HANDLE, 0x4000)
		assert.equal(INPUT_SEND_LAST_HANDLE, 0x41ff)
		assert.equal(INPUT_SEND_LAST_HANDLE - INPUT_SEND_FIRST_HANDLE + 1, 512)
	})

	void it('keeps send handles below the UFX handle range', () => {
		assert.ok(INPUT_SEND_LAST_HANDLE < 0x4200)
	})

	void it('maps supported auxiliary bus types', () => {
		assert.equal(inputSendBusTypeFromSoftkeyTarget(4), 'mono_aux')
		assert.equal(inputSendBusTypeFromSoftkeyTarget(5), 'stereo_aux')
	})

	void it('maps supported FX bus types', () => {
		assert.equal(inputSendBusTypeFromSoftkeyTarget(6), 'mono_fx')
		assert.equal(inputSendBusTypeFromSoftkeyTarget(7), 'stereo_fx')
	})

	void it('rejects unsupported and unverified target types', () => {
		for (const type of [undefined, -1, 0, 1, 2, 3, 8, 9, 10, 11, 12, 18, 19, 255, NaN, Infinity, 4.5]) {
			assert.equal(inputSendBusTypeFromSoftkeyTarget(type), undefined)
		}
	})
})
