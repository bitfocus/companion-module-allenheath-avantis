import type { AvantisConsoleMixConfiguration } from './console-config-discovery.js'

export const INPUT_SEND_BASE_PATH = 0x6f40
export const INPUT_SEND_PATH_STRIDE = 0x38

export type InputSendBusType = 'mono_fx' | 'stereo_fx' | 'mono_aux' | 'stereo_aux'

export function inputSendPathFromConsoleLayout(
	layout: AvantisConsoleMixConfiguration,
	input: number,
	busType: InputSendBusType,
	busNumber: number,
): number | undefined {
	if (!Number.isInteger(input) || input < 1 || input > 96) return undefined

	if (!Number.isInteger(busNumber) || busNumber < 1) return undefined

	if (layout.mainMode !== 'LR') return undefined

	if (layout.monoMatrices !== 0 || layout.stereoMatrices !== 0) return undefined

	const counts = [
		layout.monoGroups,
		layout.stereoGroups,
		layout.monoFx,
		layout.stereoFx,
		layout.monoAuxes,
		layout.stereoAuxes,
	]

	if (counts.some((count) => !Number.isInteger(count) || count < 0)) return undefined

	const groupWidth = layout.monoGroups + 2 * layout.stereoGroups

	const fxWidth = layout.monoFx + 2 * layout.stereoFx

	const auxWidth = layout.monoAuxes + 2 * layout.stereoAuxes

	if (groupWidth + fxWidth + auxWidth > INPUT_SEND_PATH_STRIDE) return undefined

	const inputBase = INPUT_SEND_BASE_PATH + (input - 1) * INPUT_SEND_PATH_STRIDE

	const index = busNumber - 1

	switch (busType) {
		case 'mono_fx':
			if (busNumber > layout.monoFx) return undefined

			return inputBase + groupWidth + index

		case 'stereo_fx':
			if (busNumber > layout.stereoFx) return undefined

			return inputBase + groupWidth + layout.monoFx + index * 2

		case 'mono_aux':
			if (busNumber > layout.monoAuxes) return undefined

			return inputBase + groupWidth + fxWidth + index

		case 'stereo_aux':
			if (busNumber > layout.stereoAuxes) return undefined

			return inputBase + groupWidth + fxWidth + layout.monoAuxes + index * 2

		default:
			return undefined
	}
}

export function isVerifiedInputSendLayout(layout: AvantisConsoleMixConfiguration): boolean {
	if (layout.mainMode !== 'LR') return false

	if (layout.monoMatrices !== 0 || layout.stereoMatrices !== 0) return false

	const signature = [
		layout.monoGroups,
		layout.stereoGroups,
		layout.monoFx,
		layout.stereoFx,
		layout.monoAuxes,
		layout.stereoAuxes,
	].join(':')

	return ['10:0:12:0:10:6', '8:1:10:1:8:7', '4:1:6:1:8:7'].includes(signature)
}

export const INPUT_SEND_SYNC_FAMILY = 0x28
export const INPUT_SEND_SYNC_PARAMETER = 0x0001
export const INPUT_SEND_FIRST_HANDLE = 0x4000
export const INPUT_SEND_LAST_HANDLE = 0x41ff

export interface InputSendSubscription {
	cacheKey: string
	input: number
	busType: InputSendBusType
	busNumber: number
	path: number
	handle: number
	srcChannel: number
	destMidiChnl: number
	destChannel: number
}

export function inputSendBusTypeFromSoftkeyTarget(targetType?: number): InputSendBusType | undefined {
	switch (targetType) {
		case 4:
			return 'mono_aux'
		case 5:
			return 'stereo_aux'
		case 6:
			return 'mono_fx'
		case 7:
			return 'stereo_fx'
		default:
			return undefined
	}
}
