import type { VirtualSoundcheckMode } from './virtual-soundcheck.js'

export const SOFTKEY_COUNT = 24
const FIRST_PROPERTY = 0x1030
const FAMILY = 0x1478

// Extended protocol mappings require live console verification.

export type SoftkeyFunctionId =
	| 'unsupported'
	| 'muteGroup'
	| 'mute'
	| 'mix'
	| 'levelUp'
	| 'levelDown'
	| 'sendLevelUp'
	| 'sendLevelDown'
	| 'virtualSoundcheck'
	| 'globalTapTempo'
	| 'localTapTempo'
	| 'sceneRecall'
	| 'sceneGo'
	| 'sceneStore'
	| 'sceneNew'
	| 'sceneUpdate'
	| 'sceneNext'
	| 'scenePrevious'
	| 'lockMasterStrips'
	| 'peakHoldReset'
	| 'soloInPlace'
	| 'ammControl'
	| 'ammChannel'
	| 'ufxBypass'
	| 'smartRotary'
	| 'channelProcessing'
	| 'pafl'
	| 'paflSurface'
	| 'paflClear'
	| 'paflMixSelScene'
	| 'sel'
	| 'faderStart'
	| 'faderOnOff'
	| 'assign'
	| 'talkbackAssign'
	| 'talkback'
	| 'customMidi'
	| 'dcaSpill'
	| 'usbStopPlayback'
	| 'usbPlayPause'
	| 'usbStopRecord'
	| 'usbRecord'

export type SoftkeyScreen = 'Left' | 'Right' | 'Both' | 'None'

export type SoftkeyAssignment = {
	label: string
	functionId: SoftkeyFunctionId

	channelType?: number
	channelNumber?: number
	targetType?: number
	targetNumber?: number

	sceneRecall?: number
	autoIncrement?: boolean

	processingType?: number
	ammNumber?: number
	ufxNumber?: number

	screen?: SoftkeyScreen
	paflNumber?: number

	inverted?: boolean
	latching?: boolean

	fxRack?: 'FX' | 'UFX'
	fxNumber?: number

	midiPressHex?: string
	midiReleaseHex?: string

	levelMinRaw?: number
	levelMaxRaw?: number

	muteGroup?: number
	mainLevelDown?: true
	mainLevelUp?: true
	vscMode?: VirtualSoundcheckMode
	globalTapTempo?: true
	usbStop?: 'playback' | 'recording'
}

export const SOFTKEY_CHANNEL_TYPES: Readonly<Record<number, string>> = {
	1: 'Input',
	2: 'Mono Group',
	3: 'Stereo Group',
	4: 'Mono Aux',
	5: 'Stereo Aux',
	6: 'Mono FX Send',
	7: 'Stereo FX Send',
	8: 'Main',
	9: 'Mono Matrix',
	10: 'Stereo Matrix',
	11: 'FX Return',
	12: 'DCA',
	18: 'Stereo UFX Send',
	19: 'UFX Return',
}

const TALKBACK_BUS_TYPES: Readonly<Record<number, string>> = {
	2: 'Mono Group',
	3: 'Stereo Group',
	4: 'Mono Aux',
	5: 'Stereo Aux',
	8: 'Main',
	9: 'Mono Matrix',
	10: 'Stereo Matrix',
}

const SEND_BUS_TYPES: Readonly<Record<number, string>> = {
	4: 'Mono Aux',
	5: 'Stereo Aux',
	6: 'Mono FX Send',
	7: 'Stereo FX Send',
	18: 'Stereo UFX Send',
}

const PROCESSING_TYPES = ['Preamp Model', 'LPF', 'HPF', 'Gate', 'Insert A', 'Insert B', 'Compressor', 'PEQ']

function decodeScreen(left: number, right: number): SoftkeyScreen {
	if (left === 1 && right === 1) return 'Both'
	if (left === 1) return 'Left'
	if (right === 1) return 'Right'
	return 'None'
}

export function buildSoftkeySyncMessages(family = FAMILY): Buffer[] {
	return Array.from({ length: SOFTKEY_COUNT * 2 }, (_, index) => {
		const property = FIRST_PROPERTY + (index % 2) * SOFTKEY_COUNT + Math.floor(index / 2)
		const message = Buffer.from('f00001147800030006000a000002a7103010300001f7', 'hex')
		message.writeUInt16BE(family, 3)
		message.writeUInt16BE(property, 15)
		message.writeUInt16BE(property, 17)
		return message
	})
}

export function parseSoftkeyAssignment(
	frame: Buffer,
	family = FAMILY,
): { key: number; assignment: SoftkeyAssignment } | undefined {
	if (
		frame.length < 12 ||
		frame[0] !== 0xf0 ||
		frame[1] !== 0x00 ||
		frame[2] < 0x01 ||
		frame[2] > 0x05 ||
		frame.readUInt16BE(5) !== family ||
		frame.at(-1) !== 0xf7 ||
		frame.readUInt16BE(9) !== frame.length - 12
	)
		return

	const index = frame.readUInt16BE(7) - FIRST_PROPERTY
	if (index < 0 || index >= SOFTKEY_COUNT * 2) return

	const payload = frame.subarray(11, -1)
	const hex = payload.toString('hex')

	let assignment: SoftkeyAssignment = {
		label: 'Unsupported assignment',
		functionId: 'unsupported',
	}

	// Mute Group
	if (
		payload.length === 6 &&
		payload.toString('hex', 0, 5) === '140101010c' &&
		payload[5] >= 0x10 &&
		payload[5] <= 0x17
	) {
		const muteGroup = payload[5] - 0x0f
		assignment = {
			label: `Mute Group ${muteGroup}`,
			functionId: 'muteGroup',
			muteGroup,
		}

		// Main LR Level Up
	} else if (hex === '0601000108000100008a00') {
		assignment = {
			label: 'Level Up · Main LR',
			functionId: 'levelUp',
			channelType: 8,
			channelNumber: 1,
			levelMinRaw: payload.readUInt16BE(7),
			levelMaxRaw: payload.readUInt16BE(9),
			mainLevelUp: true,
		}

		// Virtual Soundcheck
	} else if (hex === '2201020102') {
		assignment = {
			label: 'Virtual SoundCheck',
			functionId: 'virtualSoundcheck',
			vscMode: 2,
		}
	} else if (hex === '2201020101') {
		assignment = {
			label: 'Record Send',
			functionId: 'virtualSoundcheck',
			vscMode: 1,
		}
	} else if (hex === '2201020100') {
		assignment = {
			label: 'VSC Inactive',
			functionId: 'virtualSoundcheck',
			vscMode: 0,
		}

		// Global Tap Tempo
	} else if (hex === '0b0103020101000001') {
		assignment = {
			label: 'Global Tap Tempo',
			functionId: 'globalTapTempo',
			globalTapTempo: true,
		}

		// Scene Go
	} else if (hex === '0f01020101') {
		assignment = {
			label: 'Scene Go · Auto Increment',
			functionId: 'sceneGo',
			autoIncrement: true,
		}
	} else if (hex === '0f01020100') {
		assignment = {
			label: 'Scene Go',
			functionId: 'sceneGo',
			autoIncrement: false,
		}

		// Specific Scene Recall
	} else if (payload.length === 6 && payload.toString('hex', 0, 4) === '0c010201' && payload.readUInt16BE(4) < 500) {
		const sceneRecall = payload.readUInt16BE(4) + 1
		assignment = {
			label: `Scene Recall ${sceneRecall}`,
			functionId: 'sceneRecall',
			sceneRecall,
		}

		// Scene Controls
	} else if (hex === '100102020001') {
		assignment = {
			label: 'Scene Store',
			functionId: 'sceneStore',
		}
	} else if (hex === '100102020101') {
		assignment = {
			label: 'Scene New',
			functionId: 'sceneNew',
		}
	} else if (hex === '100102020201') {
		assignment = {
			label: 'Scene Update · Left',
			functionId: 'sceneUpdate',
			screen: 'Left',
		}
	} else if (hex === '100102020200') {
		assignment = {
			label: 'Scene Update · Right',
			functionId: 'sceneUpdate',
			screen: 'Right',
		}
	} else if (hex === '100102020401') {
		assignment = {
			label: 'Scene Previous',
			functionId: 'scenePrevious',
		}

		// Console Controls
	} else if (hex === '25010601') {
		assignment = {
			label: 'Lock Master Strips',
			functionId: 'lockMasterStrips',
		}
	} else if (hex === '1b010001') {
		assignment = {
			label: 'Peak Hold Reset',
			functionId: 'peakHoldReset',
		}
	} else if (hex === '1d010601') {
		assignment = {
			label: 'Solo In Place',
			functionId: 'soloInPlace',
		}

		// AMM Control
	} else if (hex === '17010201000000') {
		assignment = {
			label: 'AMM 1 · In/Out',
			functionId: 'ammControl',
			ammNumber: 1,
		}
	} else if (hex === '17010201000100') {
		assignment = {
			label: 'AMM 2 · In/Out',
			functionId: 'ammControl',
			ammNumber: 2,
		}

		// UFX Bypass
	} else if (payload.length === 5 && payload.toString('hex', 0, 4) === '27010201' && payload[4] < 8) {
		const ufxNumber = payload[4] + 1
		assignment = {
			label: `UFX ${ufxNumber} · Bypass`,
			functionId: 'ufxBypass',
			ufxNumber,
		}

		// Smart Rotary
	} else if (hex === '260104010100') {
		assignment = {
			label: 'Smart Rotary · Left',
			functionId: 'smartRotary',
			screen: 'Left',
		}
	} else if (hex === '260104010001') {
		assignment = {
			label: 'Smart Rotary · Right',
			functionId: 'smartRotary',
			screen: 'Right',
		}
	} else if (hex === '260104010101') {
		assignment = {
			label: 'Smart Rotary · Both',
			functionId: 'smartRotary',
			screen: 'Both',
		}

		// Input Mute
	} else if (payload.length === 6 && payload.toString('hex', 0, 5) === '0201010101' && payload[5] < 96) {
		assignment = {
			label: `Mute · Input ${payload[5] + 1}`,
			functionId: 'mute',
			channelType: 1,
			channelNumber: payload[5] + 1,
		}

		// Input Mix
	} else if (payload.length === 6 && payload.toString('hex', 0, 5) === '0301040101' && payload[5] < 96) {
		assignment = {
			label: `Mix · Input ${payload[5] + 1}`,
			functionId: 'mix',
			channelType: 1,
			channelNumber: payload[5] + 1,
		}

		// AMM Channel
	} else if (payload.length === 7 && payload.toString('hex', 0, 6) === '170106010100' && payload[6] < 96) {
		assignment = {
			label: `AMM 1 · Input ${payload[6] + 1}`,
			functionId: 'ammChannel',
			ammNumber: 1,
			channelType: 1,
			channelNumber: payload[6] + 1,
		}

		// Channel Processing
	} else if (
		payload.length === 7 &&
		payload.toString('hex', 0, 4) === '23010201' &&
		payload[4] >= 1 &&
		payload[4] <= 8 &&
		payload[5] === 1 &&
		payload[6] < 96
	) {
		const processingType = payload[4]
		assignment = {
			label: `${PROCESSING_TYPES[processingType - 1]} · Input ${payload[6] + 1}`,
			functionId: 'channelProcessing',
			processingType,
			channelType: 1,
			channelNumber: payload[6] + 1,
		}

		// PAFL
	} else if (payload.length === 9 && payload.toString('hex', 0, 5) === '0401030101' && payload[5] < 96) {
		assignment = {
			label: `PAFL · Input ${payload[5] + 1}`,
			functionId: 'pafl',
			channelType: 1,
			channelNumber: payload[5] + 1,
		}

		// Sel
	} else if (
		payload.length === 9 &&
		payload.toString('hex', 0, 5) === '2101020101' &&
		payload[5] < 96 &&
		payload[6] === 1 &&
		payload[7] <= 1 &&
		payload[8] <= 1
	) {
		const screen = decodeScreen(payload[7], payload[8])
		assignment = {
			label: `Sel · Input ${payload[5] + 1} · ${screen}`,
			functionId: 'sel',
			channelType: 1,
			channelNumber: payload[5] + 1,
			screen,
		}

		// Fader Start
	} else if (payload.length === 6 && payload.toString('hex', 0, 5) === '190101010c' && payload[5] < 16) {
		assignment = {
			label: `Fader Start · DCA ${payload[5] + 1}`,
			functionId: 'faderStart',
			channelType: 12,
			channelNumber: payload[5] + 1,
		}

		// Fader On/Off
	} else if (hex === '180101010100') {
		assignment = {
			label: 'Fader On/Off',
			functionId: 'faderOnOff',
		}

		// Smart Rotary without screen
	} else if (hex === '260104010000') {
		assignment = {
			label: 'Smart Rotary · None',
			functionId: 'smartRotary',
			screen: 'None',
		}

		// Assign On/Off
	} else if (
		payload.length === 9 &&
		payload.toString('hex', 0, 3) === '1c0104' &&
		payload[3] <= 1 &&
		payload[4] === 1 &&
		payload[5] < 96 &&
		payload[6] === 1 &&
		payload[7] === 12 &&
		payload[8] < 16
	) {
		const inverted = payload[3] === 0
		const mode = inverted ? 'Assign Invert' : 'Assign'

		assignment = {
			label: `${mode} · Input ${payload[5] + 1} → DCA ${payload[8] + 1}`,
			functionId: 'assign',
			channelType: 1,
			channelNumber: payload[5] + 1,
			targetType: 12,
			targetNumber: payload[8] + 1,
			inverted,
		}

		// Talkback Assign
	} else if (payload.length === 6 && payload.toString('hex', 0, 4) === '0a010201') {
		const bus = TALKBACK_BUS_TYPES[payload[4]]

		if (bus) {
			assignment = {
				label: `Talkback Assign · ${bus} ${payload[5] + 1}`,
				functionId: 'talkbackAssign',
				targetType: payload[4],
				targetNumber: payload[5] + 1,
			}
		}

		// Local Tap Tempo
	} else if (
		payload.length === 9 &&
		payload.toString('hex', 0, 5) === '0b01030200' &&
		payload[5] <= 1 &&
		payload[6] < 8 &&
		payload[7] === 0 &&
		payload[8] <= 1
	) {
		const fxRack = payload[5] === 1 ? 'FX' : 'UFX'
		const fxNumber = payload[6] + 1

		assignment = {
			label: `Tap Tempo · ${fxRack} ${fxNumber}`,
			functionId: 'localTapTempo',
			fxRack,
			fxNumber,
		}

		// PAFL Mix Sel Scene
	} else if (payload.length === 14 && payload.toString('hex', 0, 5) === '0501030101' && payload[5] < 96) {
		assignment = {
			label: `PAFL Mix Sel Scene · Input ${payload[5] + 1}`,
			functionId: 'paflMixSelScene',
			channelType: 1,
			channelNumber: payload[5] + 1,
		}

		// Custom MIDI
	} else if (payload.length >= 6 && payload.toString('hex', 0, 4) === '0d010001') {
		const pressLength = payload[4]
		const releaseOffset = 5 + pressLength

		if (releaseOffset < payload.length && releaseOffset + 1 + payload[releaseOffset] === payload.length) {
			assignment = {
				label: 'Custom MIDI',
				functionId: 'customMidi',
				midiPressHex: payload.subarray(5, releaseOffset).toString('hex'),
				midiReleaseHex: payload.subarray(releaseOffset + 1).toString('hex'),
			}
		}

		// Send Level Up / Down
	} else if (
		payload.length === 14 &&
		payload.toString('hex', 1, 4) === '010001' &&
		(payload[0] === 8 || payload[0] === 9) &&
		payload[4] === 1 &&
		payload[5] < 96
	) {
		const direction = payload[0] === 8 ? 'Up' : 'Down'
		const bus = SEND_BUS_TYPES[payload[12]]

		if (bus) {
			assignment = {
				label: `Send Level ${direction} · Input ${payload[5] + 1} → ${bus} ${payload[13] + 1}`,
				functionId: payload[0] === 8 ? 'sendLevelUp' : 'sendLevelDown',
				channelType: 1,
				channelNumber: payload[5] + 1,
				targetType: payload[12],
				targetNumber: payload[13] + 1,
				levelMinRaw: payload.readUInt16BE(7),
				levelMaxRaw: payload.readUInt16BE(9),
			}
		}

		// DCA Spill
	} else if (hex === '16010501') {
		assignment = {
			label: 'DCA Spill Active',
			functionId: 'dcaSpill',
		}

		// Talkback
	} else if (hex === '200102020001') {
		assignment = {
			label: 'Talkback · Latching',
			functionId: 'talkback',
			latching: true,
		}
	} else if (hex === '200102020000') {
		assignment = {
			label: 'Talkback · Momentary',
			functionId: 'talkback',
			latching: false,
		}

		// PAFL Surface
	} else if (payload.length === 5 && payload.toString('hex', 0, 4) === '1f010301' && payload[4] <= 1) {
		assignment = {
			label: `PAFL Surface ${payload[4] + 1}`,
			functionId: 'paflSurface',
			paflNumber: payload[4] + 1,
		}

		// PAFL Clear
	} else if (
		payload.length === 6 &&
		payload.toString('hex', 0, 4) === '0e010301' &&
		payload[4] <= 1 &&
		payload[5] === 0
	) {
		assignment = {
			label: `PAFL Clear ${payload[4] + 1}`,
			functionId: 'paflClear',
			paflNumber: payload[4] + 1,
		}

		// USB Transport
	} else if (payload.length >= 7 && payload.toString('hex', 0, 4) === '24010201') {
		if (payload[4] === 0) {
			assignment = {
				label: 'USB Stop Playback',
				functionId: 'usbStopPlayback',
				usbStop: 'playback',
			}
		} else if (payload[4] === 1) {
			assignment = {
				label: 'USB Play / Pause',
				functionId: 'usbPlayPause',
			}
		} else if (payload[4] === 2) {
			assignment = {
				label: 'USB Stop Record',
				functionId: 'usbStopRecord',
				usbStop: 'recording',
			}
		} else if (payload[4] === 3) {
			assignment = {
				label: 'USB Record',
				functionId: 'usbRecord',
			}
		}

		// Scene Next
	} else if (hex === '100102020301') {
		assignment = {
			label: 'Scene Next',
			functionId: 'sceneNext',
		}

		// Main LR Level Down
	} else if (hex === '0701000108000100008a00') {
		assignment = {
			label: 'Level Down · Main LR',
			functionId: 'levelDown',
			channelType: 8,
			channelNumber: 1,
			levelMinRaw: payload.readUInt16BE(7),
			levelMaxRaw: payload.readUInt16BE(9),
			mainLevelDown: true,
		}

		// Generic Level Up / Down
	} else if (
		payload.length === 11 &&
		payload.toString('hex', 1, 4) === '010001' &&
		(payload[0] === 6 || payload[0] === 7)
	) {
		const direction = payload[0] === 6 ? 'Up' : 'Down'
		const channel = SOFTKEY_CHANNEL_TYPES[payload[4]]

		if (channel) {
			assignment = {
				label: `Level ${direction} · ${channel} ${payload[5] + 1}`,
				functionId: payload[0] === 6 ? 'levelUp' : 'levelDown',
				channelType: payload[4],
				channelNumber: payload[5] + 1,
				levelMinRaw: payload.readUInt16BE(7),
				levelMaxRaw: payload.readUInt16BE(9),
			}
		}
	}

	return {
		key: (index % SOFTKEY_COUNT) + 1,
		assignment,
	}
}
