import assert from 'node:assert/strict'
import { it } from 'node:test'
import { buildSoftkeySyncMessages, parseSoftkeyAssignment } from './softkey-sync.js'

void it('requests the two captured SoftKey 24 properties and reads their labelled assignments', () => {
	const messages = buildSoftkeySyncMessages()
	assert.equal(messages.length, 48)
	assert.deepEqual(
		messages.slice(-2).map((message) => message.toString('hex')),
		['f00001147800030006000a000002a7104710470001f7', 'f00001147800030006000a000002a7105f105f0001f7'],
	)
	assert.deepEqual(parseSoftkeyAssignment(Buffer.from('f0000302a7147810470006140101010c17f7', 'hex')), {
		key: 24,
		assignment: { label: 'Mute Group 8', functionId: 'muteGroup', muteGroup: 8 },
	})
	assert.deepEqual(parseSoftkeyAssignment(Buffer.from('f0000302a71478105f0006100102020301f7', 'hex')), {
		key: 24,
		assignment: { label: 'Scene Next', functionId: 'sceneNext' },
	})
	assert.equal(parseSoftkeyAssignment(Buffer.from('f0000302a714781047000b140101010c17f7', 'hex')), undefined)
})

void it('reads the Level Down assignment on both captured Companion sessions', () => {
	for (const type of ['02', '04']) {
		assert.deepEqual(
			parseSoftkeyAssignment(Buffer.from(`f000${type}02a714781047000b0701000108000100008a00f7`, 'hex')),
			{
				key: 24,
				assignment: {
					label: 'Level Down · Main LR',
					functionId: 'levelDown',
					channelType: 8,
					channelNumber: 1,
					levelMinRaw: 0,
					levelMaxRaw: 0x8a00,
					mainLevelDown: true,
				},
			},
		)
	}
})

void it('decodes the captured VSC, global tempo, and Main LR Level Up assignments', () => {
	assert.deepEqual(parseSoftkeyAssignment(Buffer.from('f0000202a71478103400052201020102f7', 'hex')), {
		key: 5,
		assignment: { label: 'Virtual SoundCheck', functionId: 'virtualSoundcheck', vscMode: 2 },
	})
	assert.deepEqual(parseSoftkeyAssignment(Buffer.from('f0000202a71478103500052201020101f7', 'hex')), {
		key: 6,
		assignment: { label: 'Record Send', functionId: 'virtualSoundcheck', vscMode: 1 },
	})
	assert.deepEqual(parseSoftkeyAssignment(Buffer.from('f0000202a71478103600090b0103020101000001f7', 'hex')), {
		key: 7,
		assignment: { label: 'Global Tap Tempo', functionId: 'globalTapTempo', globalTapTempo: true },
	})
	const levelUp = parseSoftkeyAssignment(Buffer.from('f0000202a714781046000b0601000108000100008a00f7', 'hex'))
	assert.equal(levelUp?.key, 23)
	assert.equal(levelUp?.assignment.mainLevelUp, true)
})

// Synthetic protocol fixtures pending live console verification.
function buildSoftkeyTestFrame(hex: string): Buffer {
	const payload = Buffer.from(hex, 'hex')
	const header = Buffer.from('f0000202a7147810300000', 'hex')
	header.writeUInt16BE(payload.length, 9)
	return Buffer.concat([header, payload, Buffer.from('f7', 'hex')])
}

void it('decodes VSC Inactive', () => {
	assert.deepEqual(parseSoftkeyAssignment(buildSoftkeyTestFrame('2201020100')), {
		key: 1,
		assignment: { label: 'VSC Inactive', functionId: 'virtualSoundcheck', vscMode: 0 },
	})
})

void it('decodes Scene Control assignments', () => {
	const cases = [
		['0f01020100', 'Scene Go'],
		['0f01020101', 'Scene Go · Auto Increment'],
		['100102020001', 'Scene Store'],
		['100102020101', 'Scene New'],
		['100102020201', 'Scene Update · Left'],
		['100102020200', 'Scene Update · Right'],
		['100102020301', 'Scene Next'],
		['100102020401', 'Scene Previous'],
	]
	for (const [hex, label] of cases) {
		assert.equal(parseSoftkeyAssignment(buildSoftkeyTestFrame(hex))?.assignment.label, label, hex)
	}
})

void it('decodes specific Scene Recall assignments', () => {
	for (const scene of [1, 10, 100, 256, 500]) {
		const index = (scene - 1).toString(16).padStart(4, '0')
		assert.deepEqual(parseSoftkeyAssignment(buildSoftkeyTestFrame(`0c010201${index}`)), {
			key: 1,
			assignment: { label: `Scene Recall ${scene}`, functionId: 'sceneRecall', sceneRecall: scene },
		})
	}
})

void it('decodes console control assignments', () => {
	const cases = [
		['25010601', 'Lock Master Strips'],
		['1b010001', 'Peak Hold Reset'],
		['1d010601', 'Solo In Place'],
		['16010501', 'DCA Spill Active'],
		['200102020001', 'Talkback · Latching'],
		['200102020000', 'Talkback · Momentary'],
		['260104010100', 'Smart Rotary · Left'],
		['260104010001', 'Smart Rotary · Right'],
		['260104010101', 'Smart Rotary · Both'],
		['260104010000', 'Smart Rotary · None'],
	]
	for (const [hex, label] of cases) {
		assert.equal(parseSoftkeyAssignment(buildSoftkeyTestFrame(hex))?.assignment.label, label, hex)
	}
})

void it('decodes AMM assignments', () => {
	const cases = [
		['17010201000000', 'AMM 1 · In/Out'],
		['17010201000100', 'AMM 2 · In/Out'],
		['17010601010028', 'AMM 1 · Input 41'],
		['17010601010029', 'AMM 1 · Input 42'],
	]
	for (const [hex, label] of cases) {
		assert.equal(parseSoftkeyAssignment(buildSoftkeyTestFrame(hex))?.assignment.label, label, hex)
	}
})

void it('decodes all eight Channel Processing assignments', () => {
	const processing = ['Preamp Model', 'LPF', 'HPF', 'Gate', 'Insert A', 'Insert B', 'Compressor', 'PEQ']
	for (let index = 0; index < processing.length; index++) {
		const hex = `230102010${index + 1}0100`
		assert.equal(parseSoftkeyAssignment(buildSoftkeyTestFrame(hex))?.assignment.label, `${processing[index]} · Input 1`)
	}
})

void it('decodes Mute and Mix assignments for all 96 inputs', () => {
	for (let input = 1; input <= 96; input++) {
		const index = (input - 1).toString(16).padStart(2, '0')
		assert.equal(
			parseSoftkeyAssignment(buildSoftkeyTestFrame(`0201010101${index}`))?.assignment.label,
			`Mute · Input ${input}`,
		)
		assert.equal(
			parseSoftkeyAssignment(buildSoftkeyTestFrame(`0301040101${index}`))?.assignment.label,
			`Mix · Input ${input}`,
		)
	}
})

void it('decodes PAFL and Sel assignments', () => {
	const cases = [
		['040103010100010000', 'PAFL · Input 1'],
		['210102010100010100', 'Sel · Input 1 · Left'],
		['210102010100010001', 'Sel · Input 1 · Right'],
		['210102010100010101', 'Sel · Input 1 · Both'],
		['210102010100010000', 'Sel · Input 1 · None'],
		['1f01030100', 'PAFL Surface 1'],
		['1f01030101', 'PAFL Surface 2'],
		['0e0103010000', 'PAFL Clear 1'],
		['0e0103010100', 'PAFL Clear 2'],
		['050103010100020000ffff000000', 'PAFL Mix Sel Scene · Input 1'],
	]
	for (const [hex, label] of cases) {
		assert.equal(parseSoftkeyAssignment(buildSoftkeyTestFrame(hex))?.assignment.label, label, hex)
	}
})

void it('decodes Fader Start and Fader On/Off assignments', () => {
	for (let dca = 1; dca <= 16; dca++) {
		const index = (dca - 1).toString(16).padStart(2, '0')
		assert.equal(
			parseSoftkeyAssignment(buildSoftkeyTestFrame(`190101010c${index}`))?.assignment.label,
			`Fader Start · DCA ${dca}`,
		)
	}
	assert.equal(parseSoftkeyAssignment(buildSoftkeyTestFrame('180101010100'))?.assignment.label, 'Fader On/Off')
})

void it('decodes Assign On/Off and Talkback Assign', () => {
	const cases = [
		['1c0104010100010c06', 'Assign · Input 1 → DCA 7'],
		['1c0104010101010c07', 'Assign · Input 2 → DCA 8'],
		['1c0104000101010c07', 'Assign Invert · Input 2 → DCA 8'],
		['0a0102010200', 'Talkback Assign · Mono Group 1'],
		['0a0102010201', 'Talkback Assign · Mono Group 2'],
		['0a0102010301', 'Talkback Assign · Stereo Group 2'],
		['0a0102010800', 'Talkback Assign · Main 1'],
	]
	for (const [hex, label] of cases) {
		assert.equal(parseSoftkeyAssignment(buildSoftkeyTestFrame(hex))?.assignment.label, label, hex)
	}
})

void it('decodes UFX Bypass and Local Tap Tempo', () => {
	for (let unit = 1; unit <= 8; unit++) {
		const index = (unit - 1).toString(16).padStart(2, '0')
		assert.equal(
			parseSoftkeyAssignment(buildSoftkeyTestFrame(`27010201${index}`))?.assignment.label,
			`UFX ${unit} · Bypass`,
		)
	}
	const cases = [
		['0b0103020001000001', 'Tap Tempo · FX 1'],
		['0b0103020001030001', 'Tap Tempo · FX 4'],
		['0b0103020000030001', 'Tap Tempo · UFX 4'],
	]
	for (const [hex, label] of cases) {
		assert.equal(parseSoftkeyAssignment(buildSoftkeyTestFrame(hex))?.assignment.label, label, hex)
	}
})

void it('decodes Custom MIDI assignments', () => {
	assert.equal(
		parseSoftkeyAssignment(buildSoftkeyTestFrame('0d01000103903c7f03803c00'))?.assignment.label,
		'Custom MIDI',
	)
})

void it('decodes Level Up and Level Down assignments', () => {
	const cases = [
		['0601000101000100008a00', 'Level Up · Input 1'],
		['0701000101000100008a00', 'Level Down · Input 1'],
		['060100010c010100008a00', 'Level Up · DCA 2'],
		['070100010c010100008a00', 'Level Down · DCA 2'],
	]
	for (const [hex, label] of cases) {
		assert.equal(parseSoftkeyAssignment(buildSoftkeyTestFrame(hex))?.assignment.label, label, hex)
	}
})

void it('decodes Send Level Up and Send Level Down assignments', () => {
	const cases = [
		['0901000101010100008a00010400', 'Send Level Down · Input 2 → Mono Aux 1'],
		['0901000101010100008a00010401', 'Send Level Down · Input 2 → Mono Aux 2'],
		['0801000101010100008a00010500', 'Send Level Up · Input 2 → Stereo Aux 1'],
	]
	for (const [hex, label] of cases) {
		assert.equal(parseSoftkeyAssignment(buildSoftkeyTestFrame(hex))?.assignment.label, label, hex)
	}
})

void it('decodes all four USB transport assignments', () => {
	const cases = [
		['24010201000000', 'USB Stop Playback'],
		['24010201010000', 'USB Play / Pause'],
		['24010201020000', 'USB Stop Record'],
		['24010201030000', 'USB Record'],
	]
	for (const [hex, label] of cases) {
		assert.equal(parseSoftkeyAssignment(buildSoftkeyTestFrame(hex))?.assignment.label, label, hex)
	}
})

void it('rejects unsupported or out-of-range Softkey assignments', () => {
	const cases = [
		'ff',
		'0c01020101f4',
		'020101010160',
		'030104010160',
		'23010201090100',
		'2701020108',
		'190101010c10',
		'0d01000103903c7f03',
	]
	for (const hex of cases) {
		assert.equal(parseSoftkeyAssignment(buildSoftkeyTestFrame(hex))?.assignment.label, 'Unsupported assignment', hex)
	}
})

void it('provides structured Softkey function identifiers', () => {
	const cases = [
		['140101010c10', 'muteGroup'],
		['020101010100', 'mute'],
		['030104010100', 'mix'],
		['0601000101000100008a00', 'levelUp'],
		['0701000101000100008a00', 'levelDown'],
		['0801000101010100008a00010500', 'sendLevelUp'],
		['0901000101010100008a00010400', 'sendLevelDown'],
		['2201020100', 'virtualSoundcheck'],
		['2201020101', 'virtualSoundcheck'],
		['2201020102', 'virtualSoundcheck'],
		['0b0103020101000001', 'globalTapTempo'],
		['0b0103020001000001', 'localTapTempo'],
		['0c0102010009', 'sceneRecall'],
		['0f01020100', 'sceneGo'],
		['100102020001', 'sceneStore'],
		['100102020101', 'sceneNew'],
		['100102020201', 'sceneUpdate'],
		['100102020301', 'sceneNext'],
		['100102020401', 'scenePrevious'],
		['25010601', 'lockMasterStrips'],
		['1b010001', 'peakHoldReset'],
		['1d010601', 'soloInPlace'],
		['17010201000000', 'ammControl'],
		['17010601010028', 'ammChannel'],
		['2701020102', 'ufxBypass'],
		['260104010101', 'smartRotary'],
		['23010201040100', 'channelProcessing'],
		['040103010100010000', 'pafl'],
		['1f01030100', 'paflSurface'],
		['0e0103010000', 'paflClear'],
		['050103010100020000ffff000000', 'paflMixSelScene'],
		['210102010100010100', 'sel'],
		['190101010c00', 'faderStart'],
		['180101010100', 'faderOnOff'],
		['1c0104010100010c06', 'assign'],
		['0a0102010200', 'talkbackAssign'],
		['200102020001', 'talkback'],
		['0d01000103903c7f03803c00', 'customMidi'],
		['16010501', 'dcaSpill'],
		['24010201000000', 'usbStopPlayback'],
		['24010201010000', 'usbPlayPause'],
		['24010201020000', 'usbStopRecord'],
		['24010201030000', 'usbRecord'],
		['ff', 'unsupported'],
	]

	for (const [hex, functionId] of cases) {
		assert.equal(parseSoftkeyAssignment(buildSoftkeyTestFrame(hex))?.assignment.functionId, functionId, hex)
	}
})

void it('provides structured channel references for all 96 inputs', () => {
	for (let input = 1; input <= 96; input++) {
		const index = (input - 1).toString(16).padStart(2, '0')

		for (const prefix of ['0201010101', '0301040101']) {
			const assignment = parseSoftkeyAssignment(buildSoftkeyTestFrame(`${prefix}${index}`))?.assignment

			assert.equal(assignment?.channelType, 1)
			assert.equal(assignment?.channelNumber, input)
		}
	}
})

void it('provides structured source and target channel references', () => {
	const assign = parseSoftkeyAssignment(buildSoftkeyTestFrame('1c0104000101010c07'))?.assignment

	assert.equal(assign?.channelType, 1)
	assert.equal(assign?.channelNumber, 2)
	assert.equal(assign?.targetType, 12)
	assert.equal(assign?.targetNumber, 8)
	assert.equal(assign?.inverted, true)

	const send = parseSoftkeyAssignment(buildSoftkeyTestFrame('0801000101010100008a00010500'))?.assignment

	assert.equal(send?.channelType, 1)
	assert.equal(send?.channelNumber, 2)
	assert.equal(send?.targetType, 5)
	assert.equal(send?.targetNumber, 1)
	assert.equal(send?.levelMinRaw, 0)
	assert.equal(send?.levelMaxRaw, 0x8a00)
})

void it('provides structured Scene Control parameters', () => {
	assert.equal(parseSoftkeyAssignment(buildSoftkeyTestFrame('0f01020100'))?.assignment.autoIncrement, false)
	assert.equal(parseSoftkeyAssignment(buildSoftkeyTestFrame('0f01020101'))?.assignment.autoIncrement, true)
	assert.equal(parseSoftkeyAssignment(buildSoftkeyTestFrame('0c0102010009'))?.assignment.sceneRecall, 10)
	assert.equal(parseSoftkeyAssignment(buildSoftkeyTestFrame('100102020201'))?.assignment.screen, 'Left')
	assert.equal(parseSoftkeyAssignment(buildSoftkeyTestFrame('100102020200'))?.assignment.screen, 'Right')
})

void it('provides structured processing and AMM parameters', () => {
	const processing = parseSoftkeyAssignment(buildSoftkeyTestFrame('23010201040100'))?.assignment

	assert.equal(processing?.processingType, 4)
	assert.equal(processing?.channelType, 1)
	assert.equal(processing?.channelNumber, 1)

	const amm = parseSoftkeyAssignment(buildSoftkeyTestFrame('17010601010028'))?.assignment

	assert.equal(amm?.ammNumber, 1)
	assert.equal(amm?.channelType, 1)
	assert.equal(amm?.channelNumber, 41)

	assert.equal(parseSoftkeyAssignment(buildSoftkeyTestFrame('2701020102'))?.assignment.ufxNumber, 3)
})

void it('provides structured screen and PAFL parameters', () => {
	const cases = [
		['210102010100010100', 'Left'],
		['210102010100010001', 'Right'],
		['210102010100010101', 'Both'],
		['210102010100010000', 'None'],
		['260104010100', 'Left'],
		['260104010001', 'Right'],
		['260104010101', 'Both'],
		['260104010000', 'None'],
	]

	for (const [hex, screen] of cases) {
		assert.equal(parseSoftkeyAssignment(buildSoftkeyTestFrame(hex))?.assignment.screen, screen, hex)
	}

	assert.equal(parseSoftkeyAssignment(buildSoftkeyTestFrame('1f01030101'))?.assignment.paflNumber, 2)
	assert.equal(parseSoftkeyAssignment(buildSoftkeyTestFrame('0e0103010000'))?.assignment.paflNumber, 1)
})

void it('provides structured Talkback and Tap Tempo parameters', () => {
	assert.equal(parseSoftkeyAssignment(buildSoftkeyTestFrame('200102020001'))?.assignment.latching, true)
	assert.equal(parseSoftkeyAssignment(buildSoftkeyTestFrame('200102020000'))?.assignment.latching, false)

	const talkback = parseSoftkeyAssignment(buildSoftkeyTestFrame('0a0102010301'))?.assignment

	assert.equal(talkback?.targetType, 3)
	assert.equal(talkback?.targetNumber, 2)

	const tempo = parseSoftkeyAssignment(buildSoftkeyTestFrame('0b0103020001030001'))?.assignment

	assert.equal(tempo?.fxRack, 'FX')
	assert.equal(tempo?.fxNumber, 4)
})

void it('provides structured Custom MIDI press and release data', () => {
	const assignment = parseSoftkeyAssignment(buildSoftkeyTestFrame('0d01000103903c7f03803c00'))?.assignment

	assert.equal(assignment?.midiPressHex, '903c7f')
	assert.equal(assignment?.midiReleaseHex, '803c00')
})

void it('provides structured DCA and USB parameters', () => {
	const dca = parseSoftkeyAssignment(buildSoftkeyTestFrame('190101010c0f'))?.assignment

	assert.equal(dca?.channelType, 12)
	assert.equal(dca?.channelNumber, 16)

	assert.equal(parseSoftkeyAssignment(buildSoftkeyTestFrame('24010201000000'))?.assignment.usbStop, 'playback')
	assert.equal(parseSoftkeyAssignment(buildSoftkeyTestFrame('24010201020000'))?.assignment.usbStop, 'recording')
})
