type State = number | boolean
type Command = () => State | undefined
type Target = {
	pending: Command[]
	expected?: State
	timer?: ReturnType<typeof setTimeout>
}

export class ConfirmedCommandQueue {
	private readonly targets = new Map<string, Target>()
	private readonly needsFeedback = new Set<string>()

	constructor(
		private readonly onTimeout: (target: string) => void,
		private readonly timeoutMs = 1000,
	) {}

	enqueue(key: string, command: Command): boolean {
		if (this.needsFeedback.has(key)) return false
		let target = this.targets.get(key)
		if (!target) {
			target = { pending: [] }
			this.targets.set(key, target)
		}
		if (target.pending.length >= 8) return false
		target.pending.push(command)
		this.advance(key, target)
		return true
	}

	confirm(key: string, value: State): void {
		this.needsFeedback.delete(key)
		const target = this.targets.get(key)
		if (!target || target.expected !== value) return
		clearTimeout(target.timer)
		delete target.expected
		delete target.timer
		this.advance(key, target)
	}

	clearTarget(key: string): void {
		const target = this.targets.get(key)

		if (target) {
			clearTimeout(target.timer)
			this.targets.delete(key)
		}

		this.needsFeedback.delete(key)
	}

	clearMatching(prefix: string): void {
		for (const [key, target] of this.targets) {
			if (!key.startsWith(prefix)) continue

			clearTimeout(target.timer)
			this.targets.delete(key)
		}

		for (const key of this.needsFeedback) {
			if (key.startsWith(prefix)) {
				this.needsFeedback.delete(key)
			}
		}
	}

	clear(): void {
		for (const target of this.targets.values()) clearTimeout(target.timer)
		this.targets.clear()
		this.needsFeedback.clear()
	}

	private advance(key: string, target: Target): void {
		if (target.expected !== undefined) return
		const next = target.pending.shift()
		const expected = next?.()
		if (expected === undefined) {
			this.targets.delete(key)
			return
		}
		target.expected = expected
		target.timer = setTimeout(() => {
			this.targets.delete(key)
			this.needsFeedback.add(key)
			this.onTimeout(key)
		}, this.timeoutMs)
	}
}
