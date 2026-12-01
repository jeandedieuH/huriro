import { loader } from 'fumadocs-core/source'
import { docs } from '@/lib/collections'

export const source = loader({
	baseUrl: '/',
	source: docs.toFumadocsSource()
})
