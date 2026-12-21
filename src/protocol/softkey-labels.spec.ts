import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import ModuleInstance from '../main.js'
import type { SoftkeyAssignment } from './softkey-sync.js'

type SoftkeyHarness = ModuleInstance & {
	variableUpdates: Record<string, unknown>[]
}

function createHarness(): SoftkeyHarness {
	const instance = Object.create(ModuleInstance.prototype) as SoftkeyHarness

	Object.assign(instance, {
		config: {
			midiBase: 1,
			sceneNameRetrievalLimit: 500,
		},
		inputNameCache: {},
		consoleStripNameCache: {},
		sceneNameCache: {},
		softkeyAssignments: new Map<number, SoftkeyAssignment>(),
		muteGroupStates: Array.from({ length: 8 }),
		faderLevelCache: {},
		virtualSoundcheckMode: 'Inactive',
		lastSceneNumber: 0,
		lastSceneName: 'Unknown',
		variableUpdates: [],
	})

	instance.log = () => undefined
	instance.setVariableValues = (values) => instance.variableUpdates.push(values)
	instance.checkFeedbacks = () => undefined

	return instance
}

function assign(instance: SoftkeyHarness, key: number, assignment: SoftkeyAssignment): void {
	const assignments = (
		instance as unknown as {
			softkeyAssignments: Map<number, SoftkeyAssignment>
		}
	).softkeyAssignments

	assignments.set(key, assignment)
}

void describe('dynamic Softkey labels', () => {
	void it('maps all fourteen supported channel types', () => {
		const instance = createHarness()

		const expected: Record<number, string> = {
			1: 'input_name_1',
			2: 'mono_group_1_name',
			3: 'stereo_group_1_name',
			4: 'mono_aux_1_name',
			5: 'stereo_aux_1_name',
			6: 'mono_fx_send_1_name',
			7: 'stereo_fx_send_1_name',
			8: 'main_1_name',
			9: 'mono_matrix_1_name',
			10: 'stereo_matrix_1_name',
			11: 'fx_return_1_name',
			12: 'dca_1_name',
			18: 'ufx_send_1_name',
			19: 'ufx_return_1_name',
		}

		for (const [type, variableId] of Object.entries(expected)) {
			assert.equal(instance.getSoftkeyChannelVariableId(Number(type), 1), variableId)
		}

		assert.equal(instance.getSoftkeyChannelVariableId(8, 3), 'main_3_name')
	})

	void it('resolves names for all 96 input channels', () => {
		const instance = createHarness()

		for (let channel = 1; channel <= 96; channel++) {
			instance.updateSoftkeyChannelName(`input_name_${channel}`, `CH${channel}`)

			assert.equal(instance.getSoftkeyChannelName(1, channel), `CH${channel}`)
		}
	})

	void it('resolves names for bus and DCA channels', () => {
		const instance = createHarness()

		instance.updateSoftkeyChannelName('stereo_aux_2_name', 'Monitor')
		instance.updateSoftkeyChannelName('dca_16_name', 'Vocals')
		instance.updateSoftkeyChannelName('stereo_matrix_1_name', 'Stream')

		assert.equal(instance.getSoftkeyChannelName(5, 2), 'Monitor')
		assert.equal(instance.getSoftkeyChannelName(12, 16), 'Vocals')
		assert.equal(instance.getSoftkeyChannelName(10, 1), 'Stream')
	})

	void it('formats a Mute assignment using the current input name', () => {
		const instance = createHarness()

		instance.updateSoftkeyChannelName('input_name_96', 'Vocal')

		assign(instance, 1, {
			functionId: 'mute',
			label: 'Mute · Input 96',
			channelType: 1,
			channelNumber: 96,
		})

		assert.equal(instance.formatSoftkey(1), 'Mute · Vocal')
	})

	void it('formats source and destination names independently', () => {
		const instance = createHarness()

		instance.updateSoftkeyChannelName('input_name_41', 'Guitar')
		instance.updateSoftkeyChannelName('stereo_aux_2_name', 'Monitor')

		assign(instance, 1, {
			functionId: 'sendLevelUp',
			label: 'Send Level Up · Input 41 → Stereo Aux 2',
			channelType: 1,
			channelNumber: 41,
			targetType: 5,
			targetNumber: 2,
		})

		assert.equal(instance.formatSoftkey(1), 'Send Level Up · Guitar → Monitor\nUnknown')
	})

	void it('refreshes every Softkey referencing a renamed input', () => {
		const instance = createHarness()

		assign(instance, 1, {
			functionId: 'mute',
			label: 'Mute · Input 1',
			channelType: 1,
			channelNumber: 1,
		})

		assign(instance, 2, {
			functionId: 'mix',
			label: 'Mix · Input 1',
			channelType: 1,
			channelNumber: 1,
		})

		assign(instance, 3, {
			functionId: 'mute',
			label: 'Mute · Input 2',
			channelType: 1,
			channelNumber: 2,
		})

		instance.updateSoftkeyChannelName('input_name_1', 'Piano')

		assert.deepEqual(instance.variableUpdates, [
			{ softkey_1_label: 'Mute · Piano' },
			{ softkey_2_label: 'Mix · Piano' },
		])
	})

	void it('refreshes a Softkey when its destination is renamed', () => {
		const instance = createHarness()

		instance.updateSoftkeyChannelName('input_name_1', 'Piano')

		assign(instance, 4, {
			functionId: 'assign',
			label: 'Assign · Input 1 → DCA 2',
			channelType: 1,
			channelNumber: 1,
			targetType: 12,
			targetNumber: 2,
			inverted: false,
		})

		instance.updateSoftkeyChannelName('dca_2_name', 'Band')

		assert.deepEqual(instance.variableUpdates, [{ softkey_4_label: 'Assign · Piano → Band' }])
	})

	void it('refreshes Scene Recall labels after a scene name update', () => {
		const instance = createHarness()

		assign(instance, 5, {
			functionId: 'sceneRecall',
			label: 'Scene Recall 10',
			sceneRecall: 10,
		})

		instance.setLastSceneName(10, 'Song 1')

		assert.equal(instance.formatSoftkey(5), 'Scene 10 · Song 1')

		assert.ok(instance.variableUpdates.some((values) => values.softkey_5_label === 'Scene 10 · Song 1'))

		instance.setLastSceneName(10, 'Song 2')

		assert.equal(instance.formatSoftkey(5), 'Scene 10 · Song 2')
	})

	void it('retains the channel number when a name is unavailable', () => {
		const instance = createHarness()

		assign(instance, 1, {
			functionId: 'mute',
			label: 'Mute · Input 96',
			channelType: 1,
			channelNumber: 96,
		})

		assert.equal(instance.formatSoftkey(1), 'Mute · Input 96')

		instance.updateSoftkeyChannelName('input_name_96', 'Unknown')
		assert.equal(instance.formatSoftkey(1), 'Mute · Input 96')

		instance.updateSoftkeyChannelName('input_name_96', '   ')
		assert.equal(instance.formatSoftkey(1), 'Mute · Input 96')
	})

	void it('retains the scene number when a scene name is unavailable', () => {
		const instance = createHarness()

		assign(instance, 1, {
			functionId: 'sceneRecall',
			label: 'Scene Recall 500',
			sceneRecall: 500,
		})

		assert.equal(instance.formatSoftkey(1), 'Scene Recall 500')
	})

	void it('preserves the existing Mute Group status display', () => {
		const instance = createHarness()

		assign(instance, 1, {
			functionId: 'muteGroup',
			label: 'Mute Group 1',
			muteGroup: 1,
		})

		assert.equal(instance.formatSoftkey(1), 'Mute Group 1\nUnknown')

		instance.muteGroupStates[0] = true
		assert.equal(instance.formatSoftkey(1), 'Mute Group 1\nMuted')

		instance.muteGroupStates[0] = false
		assert.equal(instance.formatSoftkey(1), 'Mute Group 1\nUnmuted')
	})

	void it('preserves the existing Virtual Soundcheck status display', () => {
		const instance = createHarness()

		assign(instance, 1, {
			functionId: 'virtualSoundcheck',
			label: 'Virtual SoundCheck',
			vscMode: 2,
		})

		assert.equal(instance.formatSoftkey(1), 'Virtual SoundCheck\nInactive')
	})

	void it('preserves the existing Main LR level display', () => {
		const instance = createHarness()

		assign(instance, 1, {
			functionId: 'levelUp',
			label: 'Main LR Up',
			channelType: 8,
			channelNumber: 1,
			mainLevelUp: true,
		})

		assert.equal(instance.formatSoftkey(1), 'Main LR Up\nUnknown')
	})

	void it('handles missing and unsupported assignments safely', () => {
		const instance = createHarness()

		assert.equal(instance.formatSoftkey(1), 'Waiting for assignment')

		assign(instance, 1, {
			functionId: 'unsupported',
			label: 'Unsupported assignment',
		})

		assert.equal(instance.formatSoftkey(1), 'Unsupported assignment')
		assert.equal(instance.getSoftkeyChannelVariableId(99, 1), undefined)
		assert.equal(instance.getSoftkeyChannelVariableId(), undefined)
	})
})
