/** Decorative artwork; the headline and both actions remain live HTML. */
export function Valley() {
	return (
		<div className="valley">
			<img
				alt=""
				src="/images/hills-1440.webp"
				srcSet="/images/hills-800.webp 800w, /images/hills-1440.webp 1440w, /images/hills-2400.webp 2400w"
				sizes="100vw"
				width={1440}
				height={810}
				fetchPriority="high"
			/>
		</div>
	)
}
