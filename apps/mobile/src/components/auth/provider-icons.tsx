import Svg, { Path } from 'react-native-svg'

interface ProviderIconProps {
	readonly size?: number
	/** Monochrome icons (GitHub) follow the theme foreground colour. */
	readonly color?: string
}

export function GoogleIcon({ size = 18 }: ProviderIconProps) {
	return (
		<Svg width={size} height={size} viewBox="0 0 24 24" accessibilityElementsHidden>
			<Path
				fill="#4285F4"
				d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
			/>
			<Path
				fill="#34A853"
				d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.08.72-2.46 1.15-4.22 1.15-3.24 0-5.99-2.19-6.97-5.13H1.02v3.14C3.03 21.14 7.19 24 12 24Z"
			/>
			<Path
				fill="#FBBC05"
				d="M5.03 14.01a7.21 7.21 0 0 1 0-4.02V6.85H1.02a11.98 11.98 0 0 0 0 10.3l4.01-3.14Z"
			/>
			<Path
				fill="#EA4335"
				d="M12 4.86c1.8 0 3.41.62 4.68 1.83l3.51-3.51C18.07 1.19 15.3 0 12 0 7.19 0 3.03 2.86 1.02 6.85l4.01 3.14C6.01 7.05 8.76 4.86 12 4.86Z"
			/>
		</Svg>
	)
}

export function GitHubIcon({ size = 18, color = '#1e1617' }: ProviderIconProps) {
	return (
		<Svg width={size} height={size} viewBox="0 0 24 24" accessibilityElementsHidden>
			<Path
				fill={color}
				d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.57.1.78-.25.78-.55 0-.27-.01-1.17-.02-2.12-3.2.7-3.88-1.36-3.88-1.36-.52-1.33-1.28-1.68-1.28-1.68-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.56-.29-5.25-1.28-5.25-5.69 0-1.26.45-2.29 1.19-3.09-.12-.29-.52-1.47.11-3.06 0 0 .97-.31 3.18 1.18a11.04 11.04 0 0 1 5.79 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.77.11 3.06.74.8 1.19 1.83 1.19 3.09 0 4.42-2.7 5.4-5.27 5.68.41.36.78 1.06.78 2.15 0 1.55-.01 2.8-.01 3.18 0 .31.21.66.79.55A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z"
			/>
		</Svg>
	)
}
