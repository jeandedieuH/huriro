import type { WorkspaceEmojiDto } from '@huriro/contracts'
import { splitChatCodeBlocks, tokenizeChatBody } from '@huriro/sync-client'
import { Image, Text, View } from 'react-native'
import { useMobileRuntime } from '../../lib/runtime-context'
import { useHuriroColors } from '../../lib/theme'

interface MessageBodyProps {
	readonly bodyText: string
	readonly workspaceEmojis?: readonly WorkspaceEmojiDto[] | undefined
	readonly onPressChannel?: ((channelName: string) => void) | undefined
}

/** Lightweight markdown-lite renderer: bold/italic/strike/code, mentions, #channels, custom emoji. */
export function MessageBody({ bodyText, workspaceEmojis = [], onPressChannel }: MessageBodyProps) {
	const colors = useHuriroColors()
	const { runtime } = useMobileRuntime()
	const emojiByShortcode = new Map(workspaceEmojis.map((e) => [e.shortcode, e]))
	const segments = splitChatCodeBlocks(bodyText)

	return (
		<View className="gap-1.5">
			{segments.map((segment, segIdx) => {
				if (segment.kind === 'code') {
					return (
						<View
							key={`code-${String(segIdx)}`}
							className="rounded-xl px-3 py-2 border"
							style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
						>
							<Text selectable className="text-xs font-mono leading-5" style={{ color: colors.foreground }}>
								{segment.content}
							</Text>
						</View>
					)
				}
				if (!segment.content) return null
				const tokens = tokenizeChatBody(segment.content)
				return (
					<Text
						key={`text-${String(segIdx)}`}
						selectable
						className="text-sm leading-5"
						style={{ color: colors.foreground }}
					>
						{tokens.map((token, tokenIdx) => {
							const key = `${segIdx}-${tokenIdx}`
							switch (token.kind) {
								case 'text':
									return token.text
								case 'bold':
									return (
										<Text key={key} className="font-bold">
											{token.text}
										</Text>
									)
								case 'italic':
									return (
										<Text key={key} style={{ fontStyle: 'italic' }}>
											{token.text}
										</Text>
									)
								case 'strike':
									return (
										<Text key={key} style={{ textDecorationLine: 'line-through' }}>
											{token.text}
										</Text>
									)
								case 'inline_code':
									return (
										<Text
											key={key}
											className="font-mono text-[12px]"
											style={{ backgroundColor: colors.surfaceSecondary, color: colors.foreground }}
										>
											{` ${token.text} `}
										</Text>
									)
								case 'custom_emoji': {
									const custom = emojiByShortcode.get(token.shortcode)
									if (custom && runtime) {
										return (
											<Image
												key={key}
												accessibilityLabel={token.raw}
												source={runtime.api.resolveFileSource(
													`/api/v1/files/${encodeURIComponent(custom.fileId)}/download`
												)}
												style={{ width: 16, height: 16 }}
												resizeMode="contain"
											/>
										)
									}
									return (
										<Text key={key} style={{ color: colors.muted }}>
											{token.raw}
										</Text>
									)
								}
								case 'mention':
									return (
										<Text
											key={key}
											className="font-semibold"
											style={{ backgroundColor: `${colors.accent}1f`, color: colors.accent }}
										>
											{` ${token.raw} `}
										</Text>
									)
								case 'channel':
									return (
										<Text
											key={key}
											className="font-semibold"
											style={{ color: colors.accent }}
											onPress={onPressChannel ? () => onPressChannel(token.name) : undefined}
										>
											{token.raw}
										</Text>
									)
								default:
									return null
							}
						})}
					</Text>
				)
			})}
		</View>
	)
}
