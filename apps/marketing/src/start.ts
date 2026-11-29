import { createStart } from '@tanstack/react-start'

// Marketing is SSR'd at build time and prerendered to static HTML — unlike the
// platform (defaultSsr: false), routes here MUST render on the server.
export const startInstance = createStart(() => ({}))
