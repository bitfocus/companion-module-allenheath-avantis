import assert from 'node:assert/strict'
import { it } from 'node:test'
import { ConfirmedCommandQueue } from './confirmed-command-queue.js'

void it('serializes steps for the same target and lets independent targets proceed', () => {
	const queue = new ConfirmedCommandQueue(() => assert.fail('Unexpected timeout'))
	const writes: string[] = []
	try {
		queue.enqueue('Main', () => {
			writes.push('-1')
			return 105
		})
		queue.enqueue('Main', () => {
			writes.push('-2')
			return 103
		})
		queue.enqueue('MG8', () => {
			writes.push('Mute')
			return true
		})
		queue.confirm('Main', 0)
		assert.deepEqual(writes, ['-1', 'Mute'])
		queue.confirm('Main', 105)
		assert.deepEqual(writes, ['-1', 'Mute', '-2'])
		queue.confirm('Main', 105)
		assert.deepEqual(writes, ['-1', 'Mute', '-2'])
	} finally {
		queue.clear()
	}
})

void it('drops pending steps on timeout and waits for a new state', (context) => {
	context.mock.timers.enable({ apis: ['setTimeout'] })
	const expired: string[] = []
	const queue = new ConfirmedCommandQueue((key) => expired.push(key), 50)
	queue.enqueue('Main', () => 105)
	queue.enqueue('Main', () => assert.fail('Expired step was sent'))
	context.mock.timers.tick(50)
	assert.deepEqual(expired, ['Main'])
	assert.equal(
		queue.enqueue('Main', () => 103),
		false,
	)
	queue.confirm('Main', 105)
	assert.equal(
		queue.enqueue('Main', () => 103),
		true,
	)
	queue.clear()
	context.mock.timers.tick(50)
	assert.deepEqual(expired, ['Main'])
})
