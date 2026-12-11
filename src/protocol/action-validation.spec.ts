import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import ModuleInstance from '../main.js'

function harness(midiBase: unknown = 1): { instance: ModuleInstance; writes: string[]; logs: string[] } {
	const writes: string[] = []
	const logs: string[] = []
	const instance = Object.create(ModuleInstance.prototype) as ModuleInstance
	instance.config = { midiBase } as ModuleInstance['config']
	instance.tcpSocket = {
		readyState: 'open',
		writable: true,
		destroyed: false,
		write: (message: Buffer) => {
			writes.push(Buffer.from(message).toString('hex'))
			return true
		},
	} as unknown as ModuleInstance['tcpSocket']
	instance.faderFadeTimers = {}
	instance.faderLevelCache = {}
	instance.muteStateCache = {}
	instance.inputColorCache = []
	instance.sendLevelCache = {}
	// Every send already has a variable name, so no variable redefinition is needed.
	instance.sendVariableNames = new Proxy({}, { get: () => 'known' })
	instance.describeSendTarget = () => 'target'
	instance.log = (level: string, message: string) => logs.push(`${level}: ${message}`)
	instance.setVariableValues = () => undefined
	instance.checkFeedbacks = () => undefined
	return { instance, writes, logs }
}

void describe('action value checks', () => {
	void it('refuses a fader action with a missing or malformed level instead of sending -inf', () => {
		const { instance, writes, logs } = harness()
		for (const level of [undefined, '', 'abc', '200']) {
			instance.action({ action: 'fader_input', options: { channel: 0, level, fadeDuration: 0 } })
		}
		assert.deepEqual(writes, [])
		assert.equal(logs.filter((line) => line.startsWith("error: Did not run 'fader_input'")).length, 4)
	})

	void it('still sends valid fader, mute and send actions with the same bytes', () => {
		const { instance, writes } = harness(6)
		instance.action({ action: 'fader_input', options: { channel: 59, level: '77', fadeDuration: 0 } })
		instance.action({ action: 'mute_input', options: { channel: 2, mute: 'mute' } })
		instance.action({
			action: 'send_input_to_mono_aux',
			options: { srcChannel: 60, destChannel: 0, level: '57' },
		})
		assert.deepEqual(writes.slice(0, 2), ['b5633bb56217b5064d', '95027f950200'])
		assert.equal(writes.length, 3)
	})

	void it('refuses a numbered send level outside 0-19 instead of turning the send off', () => {
		const { instance, writes, logs } = harness()
		instance.action({
			action: 'send_input_to_mono_aux_number',
			options: { srcChannel: 0, destChannel: 0, 'level-int': 20 },
		})
		assert.deepEqual(writes, [])
		assert.match(logs.at(-1) ?? '', /0 to 19/)
		instance.action({
			action: 'send_input_to_mono_aux_number',
			options: { srcChannel: 0, destChannel: 0, 'level-int': 19 },
		})
		assert.equal(writes.length, 1)
		assert.match(String(writes[0]), /6bf7$/, 'level 19 is 0 dB (0x6B)')
	})

	void it('refuses every action when the MIDI Base Channel setting is out of range', () => {
		for (const base of [13, 16, 0]) {
			const { instance, writes, logs } = harness(base)
			instance.action({ action: 'mute_input', options: { channel: 0, mute: 'mute' } })
			assert.deepEqual(writes, [], `base ${base}`)
			assert.match(logs.at(-1) ?? '', /MIDI Base Channel must be/)
		}
	})

	void it('still runs AH-Net actions when the MIDI Base Channel setting is out of range', () => {
		const { instance, logs } = harness(13)
		let soundcheckMode: unknown
		instance.sendVirtualSoundcheckMode = (mode) => {
			soundcheckMode = mode
		}
		instance.action({ action: 'virtual_soundcheck_mode', options: { mode: 1 } })
		assert.equal(soundcheckMode, 1)
		assert.equal(
			logs.some((line) => line.includes('MIDI Base Channel')),
			false,
		)
	})
})
