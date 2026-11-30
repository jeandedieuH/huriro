import type { CSSProperties, ReactNode } from 'react'
import {
	Body,
	Column,
	Container,
	Head,
	Heading,
	Hr,
	Html,
	Img,
	Link,
	Preview,
	Row,
	Section,
	Text
} from 'react-email'
import {
	EMAIL_COLORS,
	EMAIL_FONT_SANS,
	EMAIL_TONES,
	type EmailTone,
	HURIRO_BRAND_ICON_URL,
	toSafeEmailHref
} from './theme'

export interface HuriroEmailLayoutProps {
	readonly previewText: string
	readonly heading: string
	readonly subtitle?: string | undefined
	readonly eyebrow?: string | undefined
	readonly tone?: EmailTone | undefined
	readonly workspaceName?: string | undefined
	readonly appName?: string | undefined
	readonly baseUrl?: string | undefined
	readonly footerReason?: string | undefined
	readonly preferencesUrl?: string | undefined
	/** Hosted brand icon for the header. Pass an empty string to fall back to the letter badge. */
	readonly brandIconUrl?: string | undefined
	readonly children: ReactNode
}

// NOTE: react-email splits padding onto the inner <td> of Container/Section,
// so mobile overrides must target the td (via tdClassName), never the table —
// a class on the table cannot override the td's inline padding.
const DARK_MODE_CSS = `
:root {
	color-scheme: light dark;
	supported-color-schemes: light dark;
}
@media only screen and (max-width: 600px) {
	.email-container {
		width: 100% !important;
	}
	.email-container-cell {
		padding: 16px 8px 24px !important;
	}
	.email-card-cell {
		padding: 24px 20px 20px !important;
	}
}
@media (prefers-color-scheme: dark) {
	body, .email-canvas {
		background-color: ${EMAIL_COLORS.darkCanvas} !important;
		color: ${EMAIL_COLORS.darkInkPrimary} !important;
	}
	.email-card {
		background-color: ${EMAIL_COLORS.darkCard} !important;
		border-color: ${EMAIL_COLORS.darkBorder} !important;
	}
	.email-surface {
		background-color: ${EMAIL_COLORS.darkSurfaceSubtle} !important;
		border-color: ${EMAIL_COLORS.darkBorder} !important;
	}
	.email-border {
		border-color: ${EMAIL_COLORS.darkBorder} !important;
	}
	.email-heading, .email-text {
		color: ${EMAIL_COLORS.darkInkPrimary} !important;
	}
	.email-muted {
		color: ${EMAIL_COLORS.darkInkSecondary} !important;
	}
	.email-subtle {
		color: ${EMAIL_COLORS.darkInkTertiary} !important;
	}
}
`

const bodyStyle: CSSProperties = {
	backgroundColor: EMAIL_COLORS.canvas,
	color: EMAIL_COLORS.inkPrimary,
	fontFamily: EMAIL_FONT_SANS,
	margin: '0',
	padding: '0',
	WebkitFontSmoothing: 'antialiased'
}

const containerStyle: CSSProperties = {
	maxWidth: '580px',
	margin: '0 auto',
	padding: '28px 12px 32px'
}

const headerSectionStyle: CSSProperties = {
	padding: '0 4px 16px'
}

const brandMarkCellStyle: CSSProperties = {
	width: '32px',
	verticalAlign: 'middle'
}

const brandBadgeStyle: CSSProperties = {
	display: 'inline-block',
	width: '28px',
	height: '28px',
	lineHeight: '28px',
	borderRadius: '8px',
	backgroundColor: EMAIL_COLORS.brand600,
	color: EMAIL_COLORS.white,
	fontSize: '15px',
	fontWeight: 700,
	textAlign: 'center',
	letterSpacing: '-0.02em'
}

// Email-client-safe image resets: no borders/underlines in clients that wrap imgs in links
const brandIconStyle: CSSProperties = {
	display: 'block',
	width: '28px',
	height: '28px',
	border: 'none',
	outline: 'none',
	textDecoration: 'none'
}

const wordmarkStyle: CSSProperties = {
	margin: '0',
	paddingLeft: '8px',
	fontSize: '16px',
	fontWeight: 700,
	color: EMAIL_COLORS.inkPrimary,
	letterSpacing: '-0.02em',
	lineHeight: '28px'
}

const workspacePillStyle: CSSProperties = {
	display: 'inline-block',
	padding: '4px 10px',
	borderRadius: '999px',
	backgroundColor: EMAIL_COLORS.white,
	border: `1px solid ${EMAIL_COLORS.border}`,
	color: EMAIL_COLORS.inkSecondary,
	fontSize: '12px',
	fontWeight: 500,
	lineHeight: '16px'
}

const cardStyle: CSSProperties = {
	backgroundColor: EMAIL_COLORS.card,
	border: `1px solid ${EMAIL_COLORS.border}`,
	borderRadius: '16px',
	overflow: 'hidden',
	boxShadow: '0 2px 10px rgba(17, 24, 39, 0.04)'
}

const cardBodyStyle: CSSProperties = {
	padding: '32px 32px 28px'
}

const eyebrowPillStyle = (tone: EmailTone): CSSProperties => {
	const palette = EMAIL_TONES[tone]
	return {
		display: 'inline-block',
		margin: '0 0 12px',
		padding: '4px 10px',
		borderRadius: '999px',
		backgroundColor: palette.bg,
		border: `1px solid ${palette.border}`,
		color: palette.text,
		fontSize: '11px',
		fontWeight: 600,
		letterSpacing: '0.04em',
		textTransform: 'uppercase',
		lineHeight: '14px'
	}
}

const headingStyle: CSSProperties = {
	margin: '0',
	fontSize: '22px',
	fontWeight: 700,
	lineHeight: '30px',
	letterSpacing: '-0.025em',
	color: EMAIL_COLORS.inkPrimary
}

const subtitleStyle: CSSProperties = {
	margin: '8px 0 0',
	fontSize: '14px',
	lineHeight: '22px',
	color: EMAIL_COLORS.inkSecondary
}

const footerContainerStyle: CSSProperties = {
	padding: '20px 8px 0',
	textAlign: 'center'
}

const footerTextStyle: CSSProperties = {
	margin: '0 0 8px',
	fontSize: '12px',
	lineHeight: '18px',
	color: EMAIL_COLORS.inkTertiary
}

const footerLinkStyle: CSSProperties = {
	color: EMAIL_COLORS.inkSecondary,
	textDecoration: 'underline',
	fontSize: '12px'
}

export function HuriroEmailLayout({
	previewText,
	heading,
	subtitle,
	eyebrow,
	tone = 'brand',
	workspaceName,
	appName = 'Huriro',
	baseUrl,
	footerReason,
	preferencesUrl,
	brandIconUrl = HURIRO_BRAND_ICON_URL,
	children
}: HuriroEmailLayoutProps) {
	const accentColor = EMAIL_TONES[tone].accent
	const safeAppUrl = baseUrl ? toSafeEmailHref(baseUrl, '') : ''
	const safePrefsUrl = preferencesUrl ? toSafeEmailHref(preferencesUrl, '') : ''
	// Only http(s) icon URLs are renderable — anything else falls back to the letter badge
	const safeBrandIconUrl = brandIconUrl ? toSafeEmailHref(brandIconUrl, '') : ''
	const year = new Date().getUTCFullYear()

	return (
		<Html lang="en" dir="ltr">
			<Head>
				{/* Without this, Android webview clients (Gmail app) can render at a wide
				    fallback viewport and scale the whole email down with huge margins. */}
				<meta name="viewport" content="width=device-width, initial-scale=1.0" />
				<meta name="color-scheme" content="light dark" />
				<meta name="supported-color-schemes" content="light dark" />
				<style>{DARK_MODE_CSS}</style>
			</Head>
			<Preview>{previewText}</Preview>
			<Body style={bodyStyle} className="email-canvas">
				<Container style={containerStyle} className="email-container" tdClassName="email-container-cell">
					{/* Top Brand & Workspace Bar */}
					<Section style={headerSectionStyle}>
						<Row>
							<Column style={brandMarkCellStyle}>
								{safeBrandIconUrl ? (
									<Img src={safeBrandIconUrl} alt={appName} width="28" height="28" style={brandIconStyle} />
								) : (
									<div style={brandBadgeStyle}>{(appName.trim()[0] ?? 'H').toUpperCase()}</div>
								)}
							</Column>
							<Column style={{ verticalAlign: 'middle' }}>
								<Text style={wordmarkStyle} className="email-heading">
									{appName}
								</Text>
							</Column>
							{workspaceName ? (
								<Column align="right" style={{ verticalAlign: 'middle' }}>
									<span style={workspacePillStyle} className="email-surface email-muted">
										{workspaceName}
									</span>
								</Column>
							) : null}
						</Row>
					</Section>

					{/* Primary Elevated Card */}
					<Section style={cardStyle} className="email-card">
						{/* Subtle Top Tone Accent Bar */}
						<div style={{ height: '3px', width: '100%', backgroundColor: accentColor }} />
						<Section style={cardBodyStyle} tdClassName="email-card-cell">
							{eyebrow ? <Text style={eyebrowPillStyle(tone)}>{eyebrow}</Text> : null}
							<Heading as="h1" style={headingStyle} className="email-heading">
								{heading}
							</Heading>
							{subtitle ? (
								<Text style={subtitleStyle} className="email-muted">
									{subtitle}
								</Text>
							) : null}
							<Hr
								style={{
									borderColor: EMAIL_COLORS.divider,
									borderTopWidth: '1px',
									margin: '22px 0'
								}}
								className="email-border"
							/>
							{children}
						</Section>
					</Section>

					{/* Clean External Footer */}
					<Section style={footerContainerStyle}>
						{footerReason ? (
							<Text style={footerTextStyle} className="email-subtle">
								{footerReason}
							</Text>
						) : null}
						<Text style={footerTextStyle} className="email-subtle">
							{safeAppUrl ? (
								<>
									<Link href={safeAppUrl} style={footerLinkStyle} className="email-muted">
										Open {appName}
									</Link>
									{safePrefsUrl ? ' · ' : ''}
								</>
							) : null}
							{safePrefsUrl ? (
								<Link href={safePrefsUrl} style={footerLinkStyle} className="email-muted">
									Email preferences
								</Link>
							) : null}
						</Text>
						<Text style={{ ...footerTextStyle, marginBottom: '0' }} className="email-subtle">
							© {year} {appName}. Modular workspace platform.
						</Text>
					</Section>
				</Container>
			</Body>
		</Html>
	)
}
