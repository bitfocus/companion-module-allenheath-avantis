import assert from 'node:assert/strict'
import { describe, it, type TestContext } from 'node:test'
import ModuleInstance from '../main.js'
import { buildSceneDirectoryNameRequest } from './scene-directory.js'

function directoryHarness(context: TestContext): { instance: ModuleInstance; writes: Buffer[] } {
	context.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 0 })
	const writes: Buffer[] = []
	const instance = Object.create(ModuleInstance.prototype) as ModuleInstance
	instance.config = {
		host: '192.0.2.1',
		midiBase: 1,
		ahNetStateSyncEnabled: true,
		retrieveAllSceneNames: true,
		sceneNameRetrievalLimit: 3,
	} as ModuleInstance['config']
	instance.ahNetSocket = {
		destroyed: false,
		write: (message: Buffer) => {
			writes.push(Buffer.from(message))
			return true
		},
	} as unknown as ModuleInstance['ahNetSocket']
	instance.sceneNameCache = {}
	instance.lastSceneNumber = 0
	instance.sceneDirectoryNextIndex = 0
	instance.sceneDirectoryConsecutiveTimeouts = 0
	instance.log = () => undefined
	instance.setVariableValues = () => undefined
	instance.checkFeedbacks = () => undefined
	return { instance, writes }
}

const requested = (writes: Buffer[], sceneIndex: number): boolean =>
	writes.some((write) => write.equals(buildSceneDirectoryNameRequest(sceneIndex)))

void describe('scene-name directory reliability', () => {
	void it('discards a late reply instead of storing it under the next scene', (context) => {
		const { instance, writes } = directoryHarness(context)
		instance.startSceneDirectorySync()
		assert.ok(requested(writes, 0))

		context.mock.timers.tick(1000) // Scene 1 times out.
		context.mock.timers.tick(500)
		instance.applySceneDirectoryName('Late Scene 1') // its reply arrives late
		assert.equal(requested(writes, 1), false, 'Scene 2 is not requested during the quiet period')
		assert.deepEqual(instance.sceneNameCache, {})

		context.mock.timers.tick(1500)
		assert.ok(requested(writes, 1))
		instance.applySceneDirectoryName('Two')
		assert.deepEqual(instance.sceneNameCache, { 2: 'Two' })
	})

	void it('resumes an interrupted read after a routine renewal instead of restarting or stopping', (context) => {
		const { instance, writes } = directoryHarness(context)
		instance.startSceneDirectorySync()
		instance.applySceneDirectoryName('One')
		context.mock.timers.tick(1)
		assert.ok(requested(writes, 1), 'Scene 2 is in flight when the renewal happens')

		instance.clearSceneDirectorySync(true) // renewal teardown
		assert.equal(instance.sceneDirectoryInProgress, true)
		writes.length = 0
		instance.startSceneDirectorySyncAfter(0, true) // renewal session start
		context.mock.timers.tick(0)
		assert.ok(requested(writes, 1), 'the interrupted Scene 2 is requested again')
		assert.equal(requested(writes, 0), false, 'Scene 1 is not read again')
		instance.applySceneDirectoryName('Two')
		context.mock.timers.tick(1)
		instance.applySceneDirectoryName('Three')
		context.mock.timers.tick(1)
		assert.deepEqual(instance.sceneNameCache, { 1: 'One', 2: 'Two', 3: 'Three' })
		assert.equal(instance.sceneDirectoryInProgress, false, 'the read finishes')
	})

	void it('starts over after a real outage', (context) => {
		const { instance } = directoryHarness(context)
		instance.startSceneDirectorySync()
		instance.applySceneDirectoryName('One')
		context.mock.timers.tick(1)
		instance.clearSceneDirectorySync()
		assert.equal(instance.sceneDirectoryNextIndex, 0)
		assert.equal(instance.sceneDirectoryInProgress, false)
	})
})
