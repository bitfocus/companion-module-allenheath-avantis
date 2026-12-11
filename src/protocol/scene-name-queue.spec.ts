import assert from 'node:assert/strict'
import { describe, it, type TestContext } from 'node:test'
import ModuleInstance from '../main.js'

function queueHarness(context: TestContext): {
	instance: ModuleInstance
	recalls: string[]
	logs: string[]
	variables: Record<string, unknown>
} {
	context.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 0 })
	const recalls: string[] = []
	const logs: string[] = []
	const variables: Record<string, unknown> = {}
	const instance = Object.create(ModuleInstance.prototype) as ModuleInstance
	instance.config = {
		host: '192.0.2.1',
		midiBase: 6,
		ahNetStateSyncEnabled: true,
		retrieveAllSceneNames: true,
		sceneNameRetrievalLimit: 3,
	} as ModuleInstance['config']
	instance.tcpSocket = {
		readyState: 'open',
		writable: true,
		destroyed: false,
		write: (message: Buffer) => {
			recalls.push(Buffer.from(message).toString('hex'))
			return true
		},
	} as unknown as ModuleInstance['tcpSocket']
	instance.ahNetSocket = { destroyed: false, write: () => true } as unknown as ModuleInstance['ahNetSocket']
	instance.connectionSerial = 1
	instance.pendingSceneSequences = []
	instance.sceneNameCache = {}
	instance.lastSceneNumber = 0
	instance.lastSceneName = 'Unknown'
	instance.sceneDirectoryNextIndex = 0
	instance.sceneDirectoryConsecutiveTimeouts = 0
	instance.log = (level: string, message: string) => logs.push(`${level}: ${message}`)
	instance.setVariableValues = (values: Record<string, unknown>) => Object.assign(variables, values)
	instance.checkFeedbacks = () => undefined
	context.after(() => instance.clearSceneQueue())
	return { instance, recalls, logs, variables }
}

/** Loads Scenes 1-3 with the given names through the normal directory read. */
function loadDirectory(context: TestContext, instance: ModuleInstance, names: string[]): void {
	instance.startSceneDirectorySync()
	for (const name of names) {
		instance.applySceneDirectoryName(name)
		context.mock.timers.tick(1)
	}
}

// Avantis scene recall on MIDI base 6: Bank Select 0, Program Change (scene - 1).
const recallOf = (scene: number): string => `b50000c5${(scene - 1).toString(16).padStart(2, '0')}`

void describe('scene-name queues', () => {
	void it('waits for the scene names to load, then recalls in order', (context) => {
		const { instance, recalls, variables } = queueHarness(context)
		instance.queueSceneNameSequence(['Walk In', 'Worship'], 0, 100, false)
		assert.deepEqual(recalls, [])
		assert.equal(variables.queued_scene_count, 2)
		assert.equal(variables.queued_scenes, 'Walk In, Worship')

		loadDirectory(context, instance, ['Worship', 'Walk In', 'Message'])
		context.mock.timers.tick(500)
		assert.deepEqual(recalls, [recallOf(2), recallOf(1)])
		assert.equal(variables.queued_scene_count, 0)
	})

	void it('runs at once when the names are already loaded', (context) => {
		const { instance, recalls } = queueHarness(context)
		loadDirectory(context, instance, ['Worship', 'Walk In', 'Message'])
		instance.queueSceneNameSequence(['Message'], 0, 100, false)
		context.mock.timers.tick(10)
		assert.deepEqual(recalls, [recallOf(3)])
	})

	void it('uses already-loaded names at once during an outage', (context) => {
		const { instance, recalls } = queueHarness(context)
		loadDirectory(context, instance, ['Worship', 'Walk In', 'Message'])
		instance.clearSceneDirectorySync() // outage: AH-Net lost, MIDI/TCP still up
		instance.queueSceneNameSequence(['Message'], 0, 100, false)
		context.mock.timers.tick(10)
		assert.deepEqual(recalls, [recallOf(3)], 'a live press is never held behind a reload')
	})

	void it('keeps a waiting name queue when a mistyped number queue is pressed', (context) => {
		const { instance, variables, logs } = queueHarness(context)
		instance.queueSceneNameSequence(['Worship'], 0, 100, false)
		instance.queueSceneSequence(['not-a-scene'], 0, 100, false)
		assert.ok(logs.some((line) => line.startsWith('error:')))
		assert.equal(variables.queued_scenes, 'Worship')
		assert.ok(instance.pendingNamedSceneSequence)
	})

	void it('keeps loaded names usable through a routine renewal', (context) => {
		const { instance, recalls } = queueHarness(context)
		loadDirectory(context, instance, ['Worship', 'Walk In', 'Message'])
		instance.clearSceneDirectorySync(true) // renewal teardown
		instance.queueSceneNameSequence(['Worship'], 0, 100, false)
		context.mock.timers.tick(10)
		assert.deepEqual(recalls, [recallOf(1)])
	})

	void it('lets a newer queue or Clear Queue replace a waiting name queue', (context) => {
		const { instance, recalls, variables } = queueHarness(context)
		instance.queueSceneNameSequence(['Worship'], 0, 100, false)
		instance.queueSceneSequence(['3'], 0, 100, false)
		context.mock.timers.tick(10)
		assert.deepEqual(recalls, [recallOf(3)])

		instance.queueSceneNameSequence(['Worship'], 0, 100, false)
		instance.clearSceneQueue()
		assert.equal(variables.queued_scene_count, 0)
		loadDirectory(context, instance, ['Worship', 'Walk In', 'Message'])
		context.mock.timers.tick(500)
		assert.deepEqual(recalls, [recallOf(3)], 'the cleared name queue never runs')
	})

	void it('reports an unknown name once the list has loaded and recalls nothing', (context) => {
		const { instance, recalls, logs } = queueHarness(context)
		instance.queueSceneNameSequence(['Encore'], 0, 100, false)
		loadDirectory(context, instance, ['Worship', 'Walk In', 'Message'])
		context.mock.timers.tick(500)
		assert.deepEqual(recalls, [])
		assert.ok(logs.some((line) => line.startsWith('error:') && line.includes('Encore')))
	})

	void it('keeps the press-time wait-for-next-connection choice when released later', (context) => {
		const { instance, recalls } = queueHarness(context)
		instance.queueSceneNameSequence(['Message'], 0, 100, true)
		loadDirectory(context, instance, ['Worship', 'Walk In', 'Message'])
		context.mock.timers.tick(500)
		assert.deepEqual(recalls, [], 'still waits for the next command connection')
		instance.connectionSerial = 2
		instance.processSceneQueue()
		context.mock.timers.tick(10)
		assert.deepEqual(recalls, [recallOf(3)])
	})
})
