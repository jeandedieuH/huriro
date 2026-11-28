import { describe, expect, test } from 'bun:test'
import { parseByteRange } from './range'
import { sniffContentType } from './scanner'

function makeBytes(prefix: number[], total = 32): Uint8Array {
	const buf = new Uint8Array(total)
	buf.set(prefix, 0)
	return buf
}

function makeAsciiTag(offset: number, text: string, buf: Uint8Array): Uint8Array {
	for (let i = 0; i < text.length; i++) {
		buf[offset + i] = text.charCodeAt(i)
	}
	return buf
}

describe('files scanner sniffContentType', () => {
	test('sniffs WebM video and audio containers via EBML header', () => {
		const buf = makeBytes([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x82, 0x84])
		makeAsciiTag(8, 'webm', buf)

		expect(sniffContentType(buf, 'clip.webm', 'video/webm')).toBe('video/webm')
		expect(sniffContentType(buf, 'voice.webm', 'audio/webm;codecs=opus')).toBe('audio/webm')
		expect(sniffContentType(buf, 'voice.weba')).toBe('audio/webm')
	})

	test('sniffs MP4, M4A, and QuickTime containers via ftyp major brand', () => {
		const mp4 = makeBytes([0x00, 0x00, 0x00, 0x18], 24)
		makeAsciiTag(4, 'ftypisom', mp4)
		expect(sniffContentType(mp4, 'demo.mp4', 'video/mp4')).toBe('video/mp4')
		expect(sniffContentType(mp4, 'voice.mp4', 'audio/mp4')).toBe('audio/mp4')

		const m4a = makeBytes([0x00, 0x00, 0x00, 0x18], 24)
		makeAsciiTag(4, 'ftypM4A ', m4a)
		expect(sniffContentType(m4a, 'voice.m4a')).toBe('audio/mp4')

		const mov = makeBytes([0x00, 0x00, 0x00, 0x14], 24)
		makeAsciiTag(4, 'ftypqt  ', mov)
		expect(sniffContentType(mov, 'clip.mov')).toBe('video/quicktime')
	})

	test('sniffs Ogg, WAV, FLAC, MP3, PNG, and PDF without trusting spoofed active content', () => {
		const oggAudio = makeAsciiTag(0, 'OggS\x00\x02opushead', makeBytes([], 32))
		expect(sniffContentType(oggAudio, 'clip.ogg')).toBe('audio/ogg')

		const oggVideo = makeAsciiTag(0, 'OggS\x00\x02theora', makeBytes([], 32))
		expect(sniffContentType(oggVideo, 'clip.ogv')).toBe('video/ogg')

		const wav = makeAsciiTag(8, 'WAVE', makeAsciiTag(0, 'RIFF', makeBytes([], 24)))
		expect(sniffContentType(wav, 'clip.wav')).toBe('audio/wav')

		const flac = makeAsciiTag(0, 'fLaC', makeBytes([], 16))
		expect(sniffContentType(flac, 'clip.flac')).toBe('audio/flac')

		const mp3Id3 = makeAsciiTag(0, 'ID3', makeBytes([], 16))
		expect(sniffContentType(mp3Id3, 'song.mp3')).toBe('audio/mpeg')

		const mp3Frame = makeBytes([0xff, 0xfb, 0x90, 0x00], 16)
		expect(sniffContentType(mp3Frame, 'frame.mp3')).toBe('audio/mpeg')

		const png = makeBytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 16)
		expect(sniffContentType(png, 'shot.png')).toBe('image/png')

		const pdf = makeAsciiTag(0, '%PDF-1.7', makeBytes([], 16))
		expect(sniffContentType(pdf, 'spec.pdf')).toBe('application/pdf')

		const spoofedHtml = Buffer.from('<!doctype html><script>alert(1)</script>')
		expect(sniffContentType(spoofedHtml, 'fake.mp4', 'video/mp4')).toBe('text/html')

		const spoofedSvg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')
		expect(sniffContentType(spoofedSvg, 'fake.webm', 'video/webm')).toBe('image/svg+xml')
	})
})

describe('parseByteRange', () => {
	test('handles absent, valid, open-ended, clamped, suffix, multi-range, and unsatisfiable ranges', () => {
		expect(parseByteRange(null, 1000)).toEqual({ kind: 'none' })
		expect(parseByteRange('items=0-5', 1000)).toEqual({ kind: 'none' })
		expect(parseByteRange('bytes=0-10, 20-30', 1000)).toEqual({ kind: 'none' })

		expect(parseByteRange('bytes=0-99', 1000)).toEqual({ kind: 'partial', start: 0, end: 99 })
		expect(parseByteRange('bytes=50-', 1000)).toEqual({ kind: 'partial', start: 50, end: 999 })
		expect(parseByteRange('bytes=50-5000', 1000)).toEqual({ kind: 'partial', start: 50, end: 999 })
		expect(parseByteRange('bytes=-20', 1000)).toEqual({ kind: 'partial', start: 980, end: 999 })
		expect(parseByteRange('bytes=-5000', 100)).toEqual({ kind: 'partial', start: 0, end: 99 })

		expect(parseByteRange('bytes=0-0', 0)).toEqual({ kind: 'unsatisfiable' })
		expect(parseByteRange('bytes=1000-1200', 1000)).toEqual({ kind: 'unsatisfiable' })
		expect(parseByteRange('bytes=50-10', 1000)).toEqual({ kind: 'unsatisfiable' })
		expect(parseByteRange('bytes=-0', 1000)).toEqual({ kind: 'unsatisfiable' })
		expect(parseByteRange('bytes=abc-def', 1000)).toEqual({ kind: 'unsatisfiable' })
	})
})
