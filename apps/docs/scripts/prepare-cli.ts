import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

const sourcePath = path.resolve(process.cwd(), '../../docs/api/cli.md')
const outDir = path.resolve(process.cwd(), 'content/cli')
const markdown = await readFile(sourcePath, 'utf8')
const body = markdown
	.replace(/^# huriro CLI reference \(GENERATED — do not edit\)\n+/, '')
	// MDX treats angle brackets as JSX even inside table code spans. The CLI
	// source has no fenced HTML examples, so entities are lossless here.
	.replaceAll('<', '&lt;')
	.replaceAll('>', '&gt;')

await mkdir(outDir, { recursive: true })
await writeFile(
	path.join(outDir, 'reference.mdx'),
	`---
title: CLI reference
description: Complete generated reference for the huriro command-line interface and registry tools.
---

${body}`
)
await writeFile(
	path.join(outDir, 'meta.json'),
	`${JSON.stringify({ title: 'CLI', description: 'Terminal and coding-agent interface', root: true, pages: ['index', 'reference'] }, null, 2)}\n`
)
