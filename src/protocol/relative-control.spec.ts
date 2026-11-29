import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import ModuleInstance from '../main.js'
import type { ModuleConfig } from '../config.js'

const config: ModuleConfig = {
	host: '192.0.2.10',
	midiBase: 12,
	fadeUpdatesPerSecond: 20,
	dPackEnabled: false,
	inputCount: 64,
	rackUfxInstalled: false,
	ahNetStateSyncEnabled: false,
	useManualConsoleConfig: false,
	retrieveAllSceneNames: false,
	sceneNameRetrievalLimit: 100,
	monoGroupCount: 0,
	stereoGroupCount: 0,
	monoAuxCount: 0,
	stereoAuxCount: 0,
	monoMatrixCount: 0,
	stereoMatrixCount: 0,
	monoFxSendCount: 0,
	stereoFxSendCount: 0,
	mSumEnabled: false,
	faderSubscriptions: '',
}

function protocolInstance() {
	const instance = Object.create(ModuleInstance.prototype) as ModuleInstance
	const values: Record<string, unknown> = {}
	const commands: Buffer[] = []
	instance.config = config
	instance.faderLevelCache = {}
	instance.faderFadeTimers = {}
	instance.sendLevelCache = {}
	instance.sendVariableNames = {}
	instance.pendingSceneSequences = []
	instance.setVariableDefinitions = () => undefined
	instance.setVariableValues = (next) => Object.assign(values, next)
	instance.log = () => undefined
	instance.writeCommand = (command) => {
		commands.push(command)
		return true
	}

	return { instance, values, commands }
}

void describe('relative fader and send actions', () => {
	void it('does nothing for an unknown fader level by default', () => {
		const { instance, commands } = protocolInstance()
		instance.handleFaderAdjustAction({ channel: 11, delta: 1, unknownLevel: 'none' }, 11)
		assert.deepEqual(commands, [])
	})

	void it('seeds the fader cache after a relative move and continues from it', () => {
		const { instance, values, commands } = protocolInstance()
		instance.handleFaderAdjustAction({ channel: 11, delta: 1, unknownLevel: 0x6b }, 11)
		assert.equal(commands[0]?.toString('hex'), 'bb630bbb6217bb066d')
		assert.equal(instance.faderLevelCache['11:11'], 0x6d)
		assert.equal(values.fader_input_12, '+1 dB')

		instance.handleFaderAdjustAction({ channel: 11, delta: 1 }, 11)
		assert.equal(commands[1]?.toString('hex'), 'bb630bbb6217bb066f')
		assert.equal(instance.faderLevelCache['11:11'], 0x6f)
		assert.equal(values.fader_input_12, '+2 dB')
	})

	void it('seeds the send cache from an absolute set then moves relative to it', () => {
		const { instance, values } = protocolInstance()
		instance.buildSendLevelCommand({ srcChannel: 11, destChannel: 2, level: String(0x43) }, 11, 0, 2)
		assert.equal(instance.sendLevelCache['0:11:2:2'], 0x43)
		assert.equal(values.send_in12_to_mono_aux_3, '-20 dB')

		const moved = instance.buildSendAdjustCommand({ srcChannel: 11, destChannel: 2, delta: 1 }, 11, 0, 2)
		assert.equal(moved[0]?.toString('hex'), 'f000001a501001000b0d0b0d0245f7')
		assert.equal(values.send_in12_to_mono_aux_3, '-19 dB')
	})

	void it('learns a send level from an incoming SysEx frame', () => {
		const { instance, values } = protocolInstance()
		instance.handleIncomingSendSysex(
			Buffer.from([0xf0, 0x00, 0x00, 0x1a, 0x50, 0x10, 0x01, 0x00, 0x0b, 0x0d, 0x05, 0x0d, 0x01, 0x57, 0xf7]),
		)
		assert.equal(instance.sendLevelCache['0:5:2:1'], 0x57)
		assert.equal(values.send_in6_to_mono_aux_2, '-10 dB')
	})
})
