import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import ModuleInstance from '../main.js'
import { ConfirmedCommandQueue } from './confirmed-command-queue.js'
import { buildConsoleFaderTargets } from './console-fader-sync.js'
import { getConfiguredMixLayout } from '../config.js'
import type { SoftkeyAssignment } from './softkey-sync.js'

type TestState = {
	softkeyAssignments: Map<number, SoftkeyAssignment>
	softkeyCommands: ConfirmedCommandQueue
	faderLevelCache: Record<string, number>
	muteStateCache: Record<string, boolean>
	ahNetSessionInitialized: boolean
}

function createHarness(dPackEnabled = true, midiBase = 1) {
	const instance = Object.create(ModuleInstance.prototype) as ModuleInstance

	const state: TestState = {
		softkeyAssignments: new Map(),
		softkeyCommands: new ConfirmedCommandQueue(() => undefined),
		faderLevelCache: {},
		muteStateCache: {},
		ahNetSessionInitialized: true,
	}

	Object.assign(instance, state, {
		config: {
			midiBase,
			dPackEnabled,
			rackUfxInstalled: true,
			monoGroupCount: 2,
			stereoGroupCount: 4,
			monoAuxCount: 2,
			stereoAuxCount: 7,
			monoMatrixCount: 2,
			stereoMatrixCount: 2,
			monoFxSendCount: 2,
			stereoFxSendCount: 4,
			mSumEnabled: true,
		},
		muteGroupStates: Array.from({ length: 8 }),
		ufxBypassStates: Array.from({ length: 8 }),
		usbRecorderRecording: false,
	})

	instance.log = () => undefined
	instance.setVariableValues = () => undefined
	instance.checkFeedbacks = () => undefined

	const controls = instance as unknown as {
		getSoftkeyMidiAddress(type?: number, number?: number): { midiOffset: number; channel: number } | undefined
	}

	return { instance, state, controls }
}

void describe('Softkey channel addressing', () => {
	void it('addresses Input 1 correctly', () => {
		const { controls } = createHarness()

		assert.deepEqual(controls.getSoftkeyMidiAddress(1, 1), { midiOffset: 0, channel: 0 })
	})

	void it('addresses Input 64 correctly', () => {
		const { controls } = createHarness(false)

		assert.deepEqual(controls.getSoftkeyMidiAddress(1, 64), { midiOffset: 0, channel: 63 })
	})

	void it('addresses all 96 dPack inputs correctly', () => {
		const { controls } = createHarness(true)

		for (let channel = 1; channel <= 96; channel++) {
			assert.deepEqual(controls.getSoftkeyMidiAddress(1, channel), { midiOffset: 0, channel: channel - 1 })
		}
	})

	void it('rejects inputs above 64 without dPack', () => {
		const { controls } = createHarness(false)

		assert.equal(controls.getSoftkeyMidiAddress(1, 65), undefined)

		assert.equal(controls.getSoftkeyMidiAddress(1, 96), undefined)
	})

	void it('rejects invalid channel references', () => {
		const { controls } = createHarness()

		assert.equal(controls.getSoftkeyMidiAddress(1, 0), undefined)
		assert.equal(controls.getSoftkeyMidiAddress(1, 97), undefined)
		assert.equal(controls.getSoftkeyMidiAddress(1, -1), undefined)
		assert.equal(controls.getSoftkeyMidiAddress(1, 1.5), undefined)
		assert.equal(controls.getSoftkeyMidiAddress(99, 1), undefined)
		assert.equal(controls.getSoftkeyMidiAddress(), undefined)
	})

	void it('honours a non-default MIDI base channel', () => {
		const { controls } = createHarness(true, 5)

		assert.deepEqual(controls.getSoftkeyMidiAddress(1, 96), { midiOffset: 4, channel: 95 })

		assert.deepEqual(controls.getSoftkeyMidiAddress(8, 1), { midiOffset: 8, channel: 0x30 })
	})

	void it('maps all thirteen non-input channel types', () => {
		const { instance, controls } = createHarness()

		const targets = buildConsoleFaderTargets(getConfiguredMixLayout(instance.config), true)

		const types: Record<number, string> = {
			2: 'mono_group',
			3: 'stereo_group',
			4: 'mono_aux',
			5: 'stereo_aux',
			6: 'mono_fx_send',
			7: 'stereo_fx_send',
			8: 'main',
			9: 'mono_matrix',
			10: 'stereo_matrix',
			11: 'fx_return',
			12: 'dca',
			18: 'ufx_send',
			19: 'ufx_return',
		}

		for (const [type, prefix] of Object.entries(types)) {
			const target = targets.find((entry) => entry.variableId === `fader_${prefix}_1`)

			assert.ok(target, `Missing target: ${prefix}`)

			assert.deepEqual(
				controls.getSoftkeyMidiAddress(Number(type), 1),
				{
					midiOffset: target.midiOffset,
					channel: target.midiChannel,
				},
				`Incorrect address: ${prefix}`,
			)
		}
	})

	void it('rejects channels outside the configured mix layout', () => {
		const { controls } = createHarness()

		assert.equal(controls.getSoftkeyMidiAddress(2, 3), undefined)
		assert.equal(controls.getSoftkeyMidiAddress(5, 8), undefined)
		assert.equal(controls.getSoftkeyMidiAddress(12, 17), undefined)
		assert.equal(controls.getSoftkeyMidiAddress(19, 9), undefined)
	})

	void it('rejects RackUltraFX channels when unavailable', () => {
		const { instance, controls } = createHarness()

		instance.config.rackUfxInstalled = false

		assert.equal(controls.getSoftkeyMidiAddress(18, 1), undefined)
		assert.equal(controls.getSoftkeyMidiAddress(19, 1), undefined)
	})
})

function assignInput(
	state: TestState,
	key: number,
	functionId: 'mute' | 'levelUp' | 'levelDown',
	channel: number,
	minRaw = 0x6c00,
	maxRaw = 0x8a00,
): void {
	state.softkeyAssignments.set(key, {
		functionId,
		label: `${functionId} Input ${channel}`,
		channelType: 1,
		channelNumber: channel,
		levelMinRaw: minRaw,
		levelMaxRaw: maxRaw,
	})
}

function createActionHarness() {
	const harness = createHarness()
	const { instance, state } = harness

	const faderWrites: {
		channel: number
		level: number
		midiOffset: number
	}[] = []

	const muteWrites: {
		channel: number
		mute: boolean
		midiOffset: number
	}[] = []

	Object.assign(instance, {
		clearFaderFadeTimers: () => undefined,

		sendFaderLevel: (options: { channel: number; level: string }, midiOffset: number) => {
			const level = Number(options.level)

			faderWrites.push({
				channel: options.channel,
				level,
				midiOffset,
			})

			state.faderLevelCache[`${midiOffset}:${options.channel}`] = level

			return true
		},

		handleMuteAction: (options: { channel: number; mute: string | boolean }, midiOffset: number) => {
			const key = `${midiOffset}:${options.channel}`

			const mute =
				options.mute === 'toggle' ? !state.muteStateCache[key] : options.mute === true || options.mute === 'true'

			muteWrites.push({
				channel: options.channel,
				mute,
				midiOffset,
			})

			state.muteStateCache[key] = mute

			return true
		},
	})

	return { ...harness, faderWrites, muteWrites }
}

void describe('Softkey mute execution', () => {
	void it('toggles Input 96 mute on and off', () => {
		const { instance, state, muteWrites } = createActionHarness()

		assignInput(state, 1, 'mute', 96)
		state.muteStateCache['0:95'] = false

		instance.pressConfiguredSoftkey(1)
		instance.pressConfiguredSoftkey(1)

		assert.deepEqual(muteWrites, [
			{ channel: 95, mute: true, midiOffset: 0 },
			{ channel: 95, mute: false, midiOffset: 0 },
		])
	})

	void it('does not toggle an unknown mute state', () => {
		const { instance, state, muteWrites } = createActionHarness()

		assignInput(state, 1, 'mute', 1)

		instance.pressConfiguredSoftkey(1)

		assert.equal(muteWrites.length, 0)
	})

	void it('does not send mute commands while disconnected', () => {
		const { instance, state, muteWrites } = createActionHarness()

		assignInput(state, 1, 'mute', 1)
		state.muteStateCache['0:0'] = false

		Object.assign(instance, {
			ahNetSessionInitialized: false,
		})

		instance.pressConfiguredSoftkey(1)

		assert.equal(muteWrites.length, 0)
	})
})

void describe('Softkey fader execution', () => {
	void it('raises a known input level by one dB', () => {
		const { instance, state, faderWrites } = createActionHarness()

		try {
			assignInput(state, 1, 'levelUp', 1)
			state.faderLevelCache['0:0'] = 107

			instance.pressConfiguredSoftkey(1)

			assert.deepEqual(faderWrites, [{ channel: 0, level: 109, midiOffset: 0 }])
		} finally {
			state.softkeyCommands.clear()
		}
	})

	void it('lowers a known input level by one dB', () => {
		const { instance, state, faderWrites } = createActionHarness()

		try {
			assignInput(state, 1, 'levelDown', 1)
			state.faderLevelCache['0:0'] = 107

			instance.pressConfiguredSoftkey(1)

			assert.deepEqual(faderWrites, [{ channel: 0, level: 105, midiOffset: 0 }])
		} finally {
			state.softkeyCommands.clear()
		}
	})

	void it('applies ten confirmed steps as ten dB', () => {
		const { instance, state, faderWrites } = createActionHarness()

		try {
			assignInput(state, 1, 'levelDown', 1)
			state.faderLevelCache['0:0'] = 107

			for (let step = 1; step <= 10; step++) {
				instance.pressConfiguredSoftkey(1)

				state.softkeyCommands.confirm('Fader 0:0', 107 - step * 2)
			}

			assert.equal(faderWrites.length, 10)
			assert.equal(state.faderLevelCache['0:0'], 87)
		} finally {
			state.softkeyCommands.clear()
		}
	})

	void it('waits for confirmation before sending the next step', () => {
		const { instance, state, faderWrites } = createActionHarness()

		try {
			assignInput(state, 1, 'levelDown', 1)
			state.faderLevelCache['0:0'] = 107

			instance.pressConfiguredSoftkey(1)
			instance.pressConfiguredSoftkey(1)
			instance.pressConfiguredSoftkey(1)

			assert.equal(faderWrites.length, 1)

			state.softkeyCommands.confirm('Fader 0:0', 105)

			assert.equal(faderWrites.length, 2)
			assert.equal(faderWrites[1].level, 103)

			state.softkeyCommands.confirm('Fader 0:0', 103)

			assert.equal(faderWrites.length, 3)
			assert.equal(faderWrites[2].level, 101)
		} finally {
			state.softkeyCommands.clear()
		}
	})

	void it('does not change an unknown fader level', () => {
		const { instance, state, faderWrites } = createActionHarness()

		try {
			assignInput(state, 1, 'levelUp', 1)

			instance.pressConfiguredSoftkey(1)

			assert.equal(faderWrites.length, 0)
		} finally {
			state.softkeyCommands.clear()
		}
	})

	void it('respects the configured maximum level', () => {
		const { instance, state, faderWrites } = createActionHarness()

		try {
			assignInput(state, 1, 'levelUp', 1, 0x6c00, 0x8000)
			state.faderLevelCache['0:0'] = 107

			instance.pressConfiguredSoftkey(1)

			assert.equal(faderWrites.length, 0)
		} finally {
			state.softkeyCommands.clear()
		}
	})

	void it('respects the configured minimum level', () => {
		const { instance, state, faderWrites } = createActionHarness()

		try {
			assignInput(state, 1, 'levelDown', 1, 0x6c00, 0x8000)
			state.faderLevelCache['0:0'] = 67

			instance.pressConfiguredSoftkey(1)

			assert.equal(faderWrites.length, 0)
		} finally {
			state.softkeyCommands.clear()
		}
	})

	void it('controls independent faders without blocking', () => {
		const { instance, state, faderWrites } = createActionHarness()

		try {
			assignInput(state, 1, 'levelUp', 1)
			assignInput(state, 2, 'levelDown', 96)

			state.faderLevelCache['0:0'] = 107
			state.faderLevelCache['0:95'] = 107

			instance.pressConfiguredSoftkey(1)
			instance.pressConfiguredSoftkey(2)

			assert.deepEqual(faderWrites, [
				{ channel: 0, level: 109, midiOffset: 0 },
				{ channel: 95, level: 105, midiOffset: 0 },
			])
		} finally {
			state.softkeyCommands.clear()
		}
	})

	void it('discards queued steps after a Softkey reassignment', () => {
		const { instance, state, faderWrites } = createActionHarness()

		try {
			assignInput(state, 1, 'levelDown', 1)
			state.faderLevelCache['0:0'] = 107

			instance.pressConfiguredSoftkey(1)
			instance.pressConfiguredSoftkey(1)

			assignInput(state, 1, 'levelDown', 2)

			state.softkeyCommands.confirm('Fader 0:0', 105)

			assert.equal(faderWrites.length, 1)
		} finally {
			state.softkeyCommands.clear()
		}
	})
})

void describe('Softkey scene execution', () => {
	void it('recalls the assigned scene', () => {
		const { instance, state } = createHarness()
		const recalls: number[] = []

		Object.assign(instance, {
			recallSceneNumber: (scene: number) => {
				recalls.push(scene)
				return true
			},
		})

		for (const scene of [1, 128, 256, 500]) {
			state.softkeyAssignments.set(1, {
				functionId: 'sceneRecall',
				label: `Scene Recall ${scene}`,
				sceneRecall: scene,
			})

			instance.pressConfiguredSoftkey(1)
		}

		assert.deepEqual(recalls, [1, 128, 256, 500])
	})

	void it('rejects invalid scene numbers', () => {
		const { instance, state } = createHarness()

		Object.assign(instance, {
			recallSceneNumber: () => {
				assert.fail('Invalid scene recall')
			},
		})

		for (const scene of [0, -1, 501, 1.5, undefined]) {
			state.softkeyAssignments.set(1, {
				functionId: 'sceneRecall',
				label: 'Invalid Scene',
				sceneRecall: scene,
			})

			instance.pressConfiguredSoftkey(1)
		}
	})
})

void describe('Softkey UFX bypass execution', () => {
	void it('toggles the assigned UFX bypass state', () => {
		const { instance, state } = createHarness()

		const bypassStates: (boolean | undefined)[] = Array.from({ length: 8 })

		const writes: {
			unit: number
			bypassed: boolean
		}[] = []

		bypassStates[2] = false

		Object.assign(instance, {
			ufxBypassStates: bypassStates,

			setUfxBypass: (unit: number, bypassed: boolean) => {
				writes.push({ unit, bypassed })
				bypassStates[unit - 1] = bypassed
				return true
			},
		})

		state.softkeyAssignments.set(1, {
			functionId: 'ufxBypass',
			label: 'UFX 3 Bypass',
			ufxNumber: 3,
		})

		instance.pressConfiguredSoftkey(1)
		instance.pressConfiguredSoftkey(1)

		assert.deepEqual(writes, [
			{ unit: 3, bypassed: true },
			{ unit: 3, bypassed: false },
		])
	})

	void it('rejects an unknown UFX bypass state', () => {
		const { instance, state } = createHarness()

		Object.assign(instance, {
			setUfxBypass: () => {
				assert.fail('Unknown bypass state was toggled')
			},
		})

		state.softkeyAssignments.set(1, {
			functionId: 'ufxBypass',
			label: 'UFX 3 Bypass',
			ufxNumber: 3,
		})

		instance.pressConfiguredSoftkey(1)
	})

	void it('rejects invalid UFX unit numbers', () => {
		const { instance, state } = createHarness()

		Object.assign(instance, {
			ufxBypassStates: Array(8).fill(false),

			setUfxBypass: () => {
				assert.fail('Invalid UFX unit was controlled')
			},
		})

		for (const unit of [0, -1, 9, 1.5, undefined]) {
			state.softkeyAssignments.set(1, {
				functionId: 'ufxBypass',
				label: 'Invalid UFX',
				ufxNumber: unit,
			})

			instance.pressConfiguredSoftkey(1)
		}
	})
})

void describe('Softkey USB recorder execution', () => {
	void it('starts recording when the recorder is stopped', () => {
		const { instance, state } = createHarness()
		let starts = 0

		Object.assign(instance, {
			usbRecorderRecording: false,

			startUsbRecorder: () => {
				starts++
				Object.assign(instance, {
					usbRecorderRecording: true,
				})
				return true
			},
		})

		state.softkeyAssignments.set(1, {
			functionId: 'usbRecord',
			label: 'USB Record',
		})

		instance.pressConfiguredSoftkey(1)
		instance.pressConfiguredSoftkey(1)

		assert.equal(starts, 1)
	})

	void it('does not restart an active recording', () => {
		const { instance, state } = createHarness()

		Object.assign(instance, {
			usbRecorderRecording: true,

			startUsbRecorder: () => {
				assert.fail('Active recording was restarted')
			},
		})

		state.softkeyAssignments.set(1, {
			functionId: 'usbRecord',
			label: 'USB Record',
		})

		instance.pressConfiguredSoftkey(1)
	})

	void it('does not start recording with unknown recorder state', () => {
		const { instance, state } = createHarness()

		Object.assign(instance, {
			usbRecorderRecording: undefined,

			startUsbRecorder: () => {
				assert.fail('Unknown recorder state')
			},
		})

		state.softkeyAssignments.set(1, {
			functionId: 'usbRecord',
			label: 'USB Record',
		})

		instance.pressConfiguredSoftkey(1)
	})
})

void describe('Softkey command confirmation safety', () => {
	void it('drops queued fader commands after a confirmation timeout', (context) => {
		context.mock.timers.enable({ apis: ['setTimeout'] })

		const { instance, state, faderWrites } = createActionHarness()

		try {
			assignInput(state, 1, 'levelDown', 1)
			state.faderLevelCache['0:0'] = 107

			instance.pressConfiguredSoftkey(1)
			instance.pressConfiguredSoftkey(1)
			instance.pressConfiguredSoftkey(1)

			assert.equal(faderWrites.length, 1)

			context.mock.timers.tick(1000)

			assert.equal(faderWrites.length, 1)

			instance.pressConfiguredSoftkey(1)

			assert.equal(faderWrites.length, 1)

			state.softkeyCommands.confirm('Fader 0:0', 105)

			instance.pressConfiguredSoftkey(1)

			assert.equal(faderWrites.length, 2)
			assert.equal(faderWrites[1].level, 103)
		} finally {
			state.softkeyCommands.clear()
		}
	})
})

function createSendHarness(midiBase = 1) {
	const harness = createHarness(true, midiBase)
	const { instance, state } = harness

	const commands: Buffer[] = []
	const values: Record<string, unknown> = {}

	instance.sendLevelCache = {}
	instance.confirmedSendLevelCache = {}
	instance.pendingSceneSequences = []

	Object.assign(instance, {
		inputNameCache: {},
		consoleStripNameCache: {},
		sceneNameCache: {},
	})

	instance.config.ahNetStateSyncEnabled = false
	instance.sendVariableNames = {}
	instance.setVariableDefinitions = () => undefined
	instance.setVariableValues = (next) => Object.assign(values, next)

	instance.writeCommand = (command) => {
		commands.push(command)
		return true
	}

	function assignSend(
		key: number,
		functionId: 'sendLevelUp' | 'sendLevelDown',
		channel = 1,
		targetType = 5,
		targetNumber = 1,
		minRaw = 0x6c00,
		maxRaw = 0x8000,
	) {
		state.softkeyAssignments.set(key, {
			functionId,
			label: functionId,
			channelType: 1,
			channelNumber: channel,
			targetType,
			targetNumber,
			levelMinRaw: minRaw,
			levelMaxRaw: maxRaw,
		})
	}

	function receiveLevel(level: number, sourceChannel = 0, destinationFamily = 2, destinationChannel = 0x40) {
		instance.handleIncomingSendSysex(
			Buffer.from([
				0xf0,
				0x00,
				0x00,
				0x1a,
				0x50,
				0x10,
				0x01,
				0x00,
				midiBase - 1,
				0x0d,
				sourceChannel,
				midiBase - 1 + destinationFamily,
				destinationChannel,
				level,
				0xf7,
			]),
		)
	}

	return {
		...harness,
		commands,
		values,
		assignSend,
		receiveLevel,
	}
}

void describe('Softkey send level execution', () => {
	void it('raises a confirmed send level by one dB', () => {
		const h = createSendHarness()

		try {
			h.assignSend(1, 'sendLevelUp')
			h.receiveLevel(87)
			h.instance.pressConfiguredSoftkey(1)

			assert.equal(h.commands.length, 1)
			assert.equal(h.commands[0]?.toString('hex'), 'f000001a50100100000d00024059f7')
			assert.equal(h.instance.confirmedSendLevelCache['0:0:2:64'], 87)
		} finally {
			h.state.softkeyCommands.clear()
		}
	})

	void it('lowers a confirmed send level by one dB', () => {
		const h = createSendHarness()

		try {
			h.assignSend(1, 'sendLevelDown')
			h.receiveLevel(87)
			h.instance.pressConfiguredSoftkey(1)

			assert.equal(h.commands.length, 1)
			assert.equal(h.commands[0]?.toString('hex'), 'f000001a50100100000d00024055f7')
		} finally {
			h.state.softkeyCommands.clear()
		}
	})

	void it('rejects an unknown confirmed send level', () => {
		const h = createSendHarness()

		try {
			h.assignSend(1, 'sendLevelUp')
			h.instance.sendLevelCache['0:0:2:64'] = 87
			h.instance.pressConfiguredSoftkey(1)

			assert.equal(h.commands.length, 0)
		} finally {
			h.state.softkeyCommands.clear()
		}
	})

	void it('respects the maximum send level', () => {
		const h = createSendHarness()

		try {
			h.assignSend(1, 'sendLevelUp')
			h.receiveLevel(107)
			h.instance.pressConfiguredSoftkey(1)

			assert.equal(h.commands.length, 0)
		} finally {
			h.state.softkeyCommands.clear()
		}
	})

	void it('respects the minimum send level', () => {
		const h = createSendHarness()

		try {
			h.assignSend(1, 'sendLevelDown')
			h.receiveLevel(67)
			h.instance.pressConfiguredSoftkey(1)

			assert.equal(h.commands.length, 0)
		} finally {
			h.state.softkeyCommands.clear()
		}
	})

	void it('waits for incoming feedback before sending another step', () => {
		const h = createSendHarness()

		try {
			h.assignSend(1, 'sendLevelDown')
			h.receiveLevel(87)

			h.instance.pressConfiguredSoftkey(1)
			h.instance.pressConfiguredSoftkey(1)
			h.instance.pressConfiguredSoftkey(1)

			assert.equal(h.commands.length, 1)

			h.receiveLevel(85)
			assert.equal(h.commands.length, 2)

			h.receiveLevel(83)
			assert.equal(h.commands.length, 3)

			h.receiveLevel(81)
			assert.equal(h.instance.confirmedSendLevelCache['0:0:2:64'], 81)

			assert.deepEqual(
				h.commands.map((command) => command[13]),
				[85, 83, 81],
			)
		} finally {
			h.state.softkeyCommands.clear()
		}
	})

	void it('addresses Input 96 with a non-default MIDI base', () => {
		const h = createSendHarness(5)

		try {
			h.assignSend(1, 'sendLevelUp', 96)
			h.receiveLevel(87, 95)
			h.instance.pressConfiguredSoftkey(1)

			assert.equal(h.commands.length, 1)
			assert.equal(h.commands[0]?.toString('hex'), 'f000001a50100100040d5f064059f7')
		} finally {
			h.state.softkeyCommands.clear()
		}
	})

	void it('does not send commands while disconnected', () => {
		const h = createSendHarness()

		try {
			h.assignSend(1, 'sendLevelDown')
			h.receiveLevel(87)

			h.state.ahNetSessionInitialized = false
			h.instance.ahNetSessionInitialized = false

			h.instance.pressConfiguredSoftkey(1)

			assert.equal(h.commands.length, 0)
		} finally {
			h.state.softkeyCommands.clear()
		}
	})
})

void describe('Softkey extended send level tests', () => {
	void it('addresses all five supported send destination types', () => {
		const h = createSendHarness()

		try {
			for (const type of [4, 5, 6, 7, 18]) {
				const address = h.controls.getSoftkeyMidiAddress(type, 1)
				assert.ok(address)

				h.assignSend(1, 'sendLevelUp', 1, type, 1)

				h.receiveLevel(87, 0, address.midiOffset, address.channel)

				h.instance.pressConfiguredSoftkey(1)

				const command = h.commands.at(-1)

				assert.ok(command)
				assert.equal(command[11], address.midiOffset)
				assert.equal(command[12], address.channel)
				assert.equal(command[13], 89)

				h.receiveLevel(89, 0, address.midiOffset, address.channel)
			}

			assert.equal(h.commands.length, 5)
		} finally {
			h.state.softkeyCommands.clear()
		}
	})

	void it('rejects unsupported send destinations', () => {
		const h = createSendHarness()

		try {
			for (const type of [2, 3, 8, 9, 10, 11, 12, 19, 99]) {
				h.assignSend(1, 'sendLevelUp', 1, type, 1)
				h.instance.pressConfiguredSoftkey(1)
			}

			assert.equal(h.commands.length, 0)
		} finally {
			h.state.softkeyCommands.clear()
		}
	})

	void it('rejects destinations outside the configured layout', () => {
		const h = createSendHarness()

		try {
			h.assignSend(1, 'sendLevelUp', 1, 5, 8)
			h.receiveLevel(87, 0, 2, 0x47)

			h.instance.pressConfiguredSoftkey(1)

			assert.equal(h.commands.length, 0)
		} finally {
			h.state.softkeyCommands.clear()
		}
	})

	void it('raises a send from minus infinity', () => {
		const h = createSendHarness()

		try {
			h.assignSend(1, 'sendLevelUp', 1, 5, 1, 0, 0x8000)
			h.receiveLevel(0)

			h.instance.pressConfiguredSoftkey(1)

			assert.equal(h.commands.length, 1)
			assert.equal(h.commands[0]?.[13], 7)
		} finally {
			h.state.softkeyCommands.clear()
		}
	})

	void it('lowers a send to minus infinity', () => {
		const h = createSendHarness()

		try {
			h.assignSend(1, 'sendLevelDown', 1, 5, 1, 0, 0x8000)
			h.receiveLevel(7)

			h.instance.pressConfiguredSoftkey(1)

			assert.equal(h.commands.length, 1)
			assert.equal(h.commands[0]?.[13], 0)
		} finally {
			h.state.softkeyCommands.clear()
		}
	})

	void it('updates both Softkey labels from incoming feedback', () => {
		const h = createSendHarness()

		h.assignSend(1, 'sendLevelUp')
		h.assignSend(2, 'sendLevelDown')

		h.receiveLevel(87)

		assert.ok(String(h.values.softkey_1_label).endsWith('\n-10 dB'))
		assert.ok(String(h.values.softkey_2_label).endsWith('\n-10 dB'))

		h.receiveLevel(85)

		assert.ok(String(h.values.softkey_1_label).endsWith('\n-11 dB'))
		assert.ok(String(h.values.softkey_2_label).endsWith('\n-11 dB'))
	})

	void it('discards queued send steps after a Softkey reassignment', () => {
		const h = createSendHarness()

		try {
			h.assignSend(1, 'sendLevelDown')
			h.receiveLevel(87)

			h.instance.pressConfiguredSoftkey(1)
			h.instance.pressConfiguredSoftkey(1)

			assert.equal(h.commands.length, 1)

			h.assignSend(1, 'sendLevelDown', 2)
			h.receiveLevel(85)

			assert.equal(h.commands.length, 1)
		} finally {
			h.state.softkeyCommands.clear()
		}
	})

	void it('blocks further send steps after a confirmation timeout', (context) => {
		context.mock.timers.enable({ apis: ['setTimeout'] })

		const h = createSendHarness()

		try {
			h.assignSend(1, 'sendLevelDown')
			h.receiveLevel(87)

			h.instance.pressConfiguredSoftkey(1)
			h.instance.pressConfiguredSoftkey(1)

			context.mock.timers.tick(1000)

			h.instance.pressConfiguredSoftkey(1)

			assert.equal(h.commands.length, 1)

			h.receiveLevel(85)
			h.instance.pressConfiguredSoftkey(1)

			assert.equal(h.commands.length, 2)
			assert.equal(h.commands[1]?.[13], 83)
		} finally {
			h.state.softkeyCommands.clear()
		}
	})
})

void describe('Softkey send cache invalidation', () => {
	void it('clears confirmed send levels and resets the labels', () => {
		const h = createSendHarness()

		h.assignSend(1, 'sendLevelUp')
		h.assignSend(2, 'sendLevelDown')
		h.receiveLevel(87)

		h.instance.invalidateConfirmedSendLevels()

		assert.deepEqual(h.instance.confirmedSendLevelCache, {})

		assert.ok(String(h.values.softkey_1_label).endsWith('\nUnknown'))
		assert.ok(String(h.values.softkey_2_label).endsWith('\nUnknown'))

		h.instance.pressConfiguredSoftkey(1)

		assert.equal(h.commands.length, 0)
	})

	void it('discards pending send commands during invalidation', () => {
		const h = createSendHarness()

		try {
			h.assignSend(1, 'sendLevelDown')
			h.receiveLevel(87)

			h.instance.pressConfiguredSoftkey(1)
			h.instance.pressConfiguredSoftkey(1)

			assert.equal(h.commands.length, 1)

			h.instance.invalidateConfirmedSendLevels()
			h.receiveLevel(85)

			assert.equal(h.commands.length, 1)
		} finally {
			h.state.softkeyCommands.clear()
		}
	})

	void it('preserves independent fader and mute group commands', () => {
		const h = createSendHarness()
		const writes: string[] = []

		try {
			h.state.softkeyCommands.enqueue('Fader 0:0', () => 105)

			h.state.softkeyCommands.enqueue('Fader 0:0', () => {
				writes.push('Fader')
				return 103
			})

			h.state.softkeyCommands.enqueue('Mute Group 1', () => true)

			h.state.softkeyCommands.enqueue('Mute Group 1', () => {
				writes.push('Mute Group')
				return false
			})

			h.instance.invalidateConfirmedSendLevels()

			h.state.softkeyCommands.confirm('Fader 0:0', 105)
			h.state.softkeyCommands.confirm('Mute Group 1', true)

			assert.deepEqual(writes, ['Fader', 'Mute Group'])
		} finally {
			h.state.softkeyCommands.clear()
		}
	})
})

void describe('Softkey normal send interaction', () => {
	void it('invalidates confirmed feedback after a normal send command', () => {
		const h = createSendHarness()

		h.assignSend(1, 'sendLevelUp')
		h.receiveLevel(87)

		h.instance.buildSendLevelCommand({ srcChannel: 0, destChannel: 64, level: '97' }, 0, 0, 2)

		assert.equal(h.instance.confirmedSendLevelCache['0:0:2:64'], undefined)

		assert.ok(String(h.values.softkey_1_label).endsWith('\nUnknown'))

		h.instance.pressConfiguredSoftkey(1)

		assert.equal(h.commands.length, 0)
	})

	void it('invalidates confirmed feedback after a numeric send command', () => {
		const h = createSendHarness()

		h.assignSend(1, 'sendLevelDown')
		h.receiveLevel(87)

		h.instance.buildSendLevelNumberCommand({ srcChannel: 0, destChannel: 64, 'level-int': 12 }, 0, 0, 2)

		assert.equal(h.instance.confirmedSendLevelCache['0:0:2:64'], undefined)

		h.instance.pressConfiguredSoftkey(1)

		assert.equal(h.commands.length, 0)
	})

	void it('resumes Softkey control after fresh console feedback', () => {
		const h = createSendHarness()

		try {
			h.assignSend(1, 'sendLevelDown')
			h.receiveLevel(87)

			h.instance.buildSendLevelCommand({ srcChannel: 0, destChannel: 64, level: '97' }, 0, 0, 2)

			h.receiveLevel(97)
			h.instance.pressConfiguredSoftkey(1)

			assert.equal(h.commands.length, 1)
			assert.equal(h.commands[0]?.[13], 95)
		} finally {
			h.state.softkeyCommands.clear()
		}
	})

	void it('clears only the exact send queue target', () => {
		const h = createSendHarness()
		const writes: string[] = []

		try {
			h.state.softkeyCommands.enqueue('Send 0:0:2:1', () => 87)
			h.state.softkeyCommands.enqueue('Send 0:0:2:10', () => 87)

			h.state.softkeyCommands.enqueue('Send 0:0:2:1', () => {
				writes.push('Send 1')
				return 85
			})

			h.state.softkeyCommands.enqueue('Send 0:0:2:10', () => {
				writes.push('Send 10')
				return 85
			})

			h.instance.invalidateConfirmedSendLevel('0:0:2:1')

			h.state.softkeyCommands.confirm('Send 0:0:2:1', 87)
			h.state.softkeyCommands.confirm('Send 0:0:2:10', 87)

			assert.deepEqual(writes, ['Send 10'])
		} finally {
			h.state.softkeyCommands.clear()
		}
	})
})
