import { loadKeyboards } from "$lib/keyboard/metadata"

export const ssr = false
export const prerender = false

export const load = ({ fetch }) => loadKeyboards(fetch)
