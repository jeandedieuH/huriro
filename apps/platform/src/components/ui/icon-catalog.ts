export type IconCategoryId = 'work' | 'tech' | 'design' | 'analytics' | 'people' | 'nature'

export interface IconCategoryMeta {
	readonly id: IconCategoryId
	readonly labelKey:
		| 'icon-picker.category.work'
		| 'icon-picker.category.tech'
		| 'icon-picker.category.design'
		| 'icon-picker.category.analytics'
		| 'icon-picker.category.people'
		| 'icon-picker.category.nature'
}

export interface IconCatalogEntry {
	readonly emoji: string
	readonly name: string
	readonly keywords: readonly string[]
	readonly category: IconCategoryId
}

export const ICON_CATEGORIES: readonly IconCategoryMeta[] = [
	{ id: 'work', labelKey: 'icon-picker.category.work' },
	{ id: 'tech', labelKey: 'icon-picker.category.tech' },
	{ id: 'design', labelKey: 'icon-picker.category.design' },
	{ id: 'analytics', labelKey: 'icon-picker.category.analytics' },
	{ id: 'people', labelKey: 'icon-picker.category.people' },
	{ id: 'nature', labelKey: 'icon-picker.category.nature' }
] as const

/**
 * Curated workspace icon catalog (~180 distinct emojis) organized by category.
 * The original 32 curated icons remain present, with the most common ones
 * placed at the front of the `work` category for immediate access.
 */
export const ICON_CATALOG: readonly IconCatalogEntry[] = [
	// Work & Docs (36)
	{
		emoji: '📘',
		name: 'Blue book',
		keywords: ['doc', 'wiki', 'guide', 'handbook', 'manual'],
		category: 'work'
	},
	{ emoji: '📝', name: 'Memo', keywords: ['note', 'draft', 'write', 'spec', 'doc'], category: 'work' },
	{ emoji: '✨', name: 'Sparkles', keywords: ['new', 'ai', 'magic', 'featured', 'polish'], category: 'work' },
	{
		emoji: '🚀',
		name: 'Rocket',
		keywords: ['launch', 'ship', 'release', 'project', 'fast'],
		category: 'work'
	},
	{
		emoji: '🧭',
		name: 'Compass',
		keywords: ['roadmap', 'direction', 'strategy', 'rfc', 'plan'],
		category: 'work'
	},
	{ emoji: '📌', name: 'Pushpin', keywords: ['pin', 'sticky', 'important', 'bookmark'], category: 'work' },
	{
		emoji: '🗂️',
		name: 'Card index dividers',
		keywords: ['folder', 'archive', 'organize', 'files'],
		category: 'work'
	},
	{
		emoji: '📋',
		name: 'Clipboard',
		keywords: ['checklist', 'canvas', 'summary', 'agenda'],
		category: 'work'
	},
	{ emoji: '📚', name: 'Books', keywords: ['library', 'docs', 'knowledge', 'reading'], category: 'work' },
	{ emoji: '✅', name: 'Check mark', keywords: ['done', 'complete', 'approved', 'task'], category: 'work' },
	{
		emoji: '🎯',
		name: 'Bullseye',
		keywords: ['goal', 'okr', 'target', 'objective', 'focus'],
		category: 'work'
	},
	{ emoji: '💡', name: 'Light bulb', keywords: ['idea', 'brainstorm', 'insight', 'tip'], category: 'work' },
	{ emoji: '📄', name: 'Page', keywords: ['document', 'file', 'sheet', 'blank'], category: 'work' },
	{ emoji: '📑', name: 'Bookmark tabs', keywords: ['index', 'toc', 'reference', 'tabs'], category: 'work' },
	{ emoji: '📒', name: 'Ledger', keywords: ['log', 'journal', 'notebook', 'record'], category: 'work' },
	{ emoji: '📓', name: 'Notebook', keywords: ['notes', 'meeting', 'diary', 'journal'], category: 'work' },
	{ emoji: '📁', name: 'File folder', keywords: ['directory', 'project', 'collection'], category: 'work' },
	{ emoji: '📂', name: 'Open folder', keywords: ['files', 'workspace', 'browse'], category: 'work' },
	{
		emoji: '📅',
		name: 'Calendar',
		keywords: ['schedule', 'date', 'meeting', 'sprint', 'event'],
		category: 'work'
	},
	{
		emoji: '🗓️',
		name: 'Spiral calendar',
		keywords: ['timeline', 'roadmap', 'quarter', 'plan'],
		category: 'work'
	},
	{
		emoji: '⏰',
		name: 'Alarm clock',
		keywords: ['deadline', 'reminder', 'time', 'urgent'],
		category: 'work'
	},
	{ emoji: '⏳', name: 'Hourglass', keywords: ['pending', 'waiting', 'sprint', 'timer'], category: 'work' },
	{ emoji: '📎', name: 'Paperclip', keywords: ['attachment', 'link', 'asset', 'file'], category: 'work' },
	{ emoji: '🔖', name: 'Bookmark', keywords: ['save', 'favorite', 'tag', 'marker'], category: 'work' },
	{ emoji: '🏷️', name: 'Label', keywords: ['tag', 'category', 'badge', 'price'], category: 'work' },
	{
		emoji: '📦',
		name: 'Package',
		keywords: ['deliverable', 'release', 'build', 'shipping'],
		category: 'work'
	},
	{ emoji: '📮', name: 'Postbox', keywords: ['intake', 'inbox', 'mail', 'submit'], category: 'work' },
	{ emoji: '✉️', name: 'Envelope', keywords: ['email', 'mail', 'letter', 'message'], category: 'work' },
	{
		emoji: '📢',
		name: 'Loudspeaker',
		keywords: ['announcement', 'update', 'changelog', 'broadcast'],
		category: 'work'
	},
	{ emoji: '🏆', name: 'Trophy', keywords: ['win', 'milestone', 'award', 'achievement'], category: 'work' },
	{ emoji: '🥇', name: 'Gold medal', keywords: ['first', 'top', 'priority', 'award'], category: 'work' },
	{
		emoji: '🚩',
		name: 'Triangular flag',
		keywords: ['milestone', 'flag', 'risk', 'marker'],
		category: 'work'
	},
	{ emoji: '🔑', name: 'Key', keywords: ['access', 'secret', 'onboarding', 'important'], category: 'work' },
	{ emoji: '📜', name: 'Scroll', keywords: ['policy', 'charter', 'contract', 'history'], category: 'work' },
	{
		emoji: '⚖️',
		name: 'Balance scale',
		keywords: ['legal', 'decision', 'tradeoff', 'governance'],
		category: 'work'
	},
	{ emoji: '🏛️', name: 'Classical building', keywords: ['company', 'wiki', 'hq', 'policy'], category: 'work' },

	// Tech & Engineering (32)
	{ emoji: '⚙️', name: 'Gear', keywords: ['settings', 'config', 'ops', 'system', 'engine'], category: 'tech' },
	{ emoji: '🧪', name: 'Test tube', keywords: ['qa', 'test', 'experiment', 'lab', 'beta'], category: 'tech' },
	{
		emoji: '🛡️',
		name: 'Shield',
		keywords: ['security', 'auth', 'guard', 'protect', 'compliance'],
		category: 'tech'
	},
	{
		emoji: '🔐',
		name: 'Locked with key',
		keywords: ['privacy', 'encryption', 'secret', 'vault'],
		category: 'tech'
	},
	{
		emoji: '🏗️',
		name: 'Building construction',
		keywords: ['architecture', 'infra', 'wip', 'build'],
		category: 'tech'
	},
	{
		emoji: '⚡',
		name: 'High voltage',
		keywords: ['fast', 'performance', 'power', 'automation'],
		category: 'tech'
	},
	{
		emoji: '🛠️',
		name: 'Hammer and wrench',
		keywords: ['tools', 'maintenance', 'fix', 'engineering'],
		category: 'tech'
	},
	{
		emoji: '💻',
		name: 'Laptop',
		keywords: ['dev', 'code', 'software', 'frontend', 'computer'],
		category: 'tech'
	},
	{ emoji: '🖥️', name: 'Desktop computer', keywords: ['app', 'web', 'desktop', 'monitor'], category: 'tech' },
	{ emoji: '📱', name: 'Mobile phone', keywords: ['ios', 'android', 'mobile', 'app'], category: 'tech' },
	{
		emoji: '🔌',
		name: 'Electric plug',
		keywords: ['api', 'integration', 'webhook', 'plugin'],
		category: 'tech'
	},
	{
		emoji: '🧩',
		name: 'Puzzle piece',
		keywords: ['module', 'component', 'extension', 'whiteboard'],
		category: 'tech'
	},
	{ emoji: '🐛', name: 'Bug', keywords: ['issue', 'defect', 'error', 'fix', 'triage'], category: 'tech' },
	{ emoji: '🔧', name: 'Wrench', keywords: ['fix', 'patch', 'maintenance', 'config'], category: 'tech' },
	{ emoji: '🔨', name: 'Hammer', keywords: ['build', 'refactor', 'craft', 'construct'], category: 'tech' },
	{
		emoji: '🔩',
		name: 'Nut and bolt',
		keywords: ['hardware', 'core', 'infra', 'internals'],
		category: 'tech'
	},
	{ emoji: '🗄️', name: 'File cabinet', keywords: ['database', 'storage', 'schema', 'sql'], category: 'tech' },
	{ emoji: '💾', name: 'Floppy disk', keywords: ['save', 'backup', 'snapshot', 'archive'], category: 'tech' },
	{ emoji: '☁️', name: 'Cloud', keywords: ['deploy', 'saas', 'hosting', 'aws', 'infra'], category: 'tech' },
	{
		emoji: '🌐',
		name: 'Globe with meridians',
		keywords: ['web', 'network', 'http', 'public', 'i18n'],
		category: 'tech'
	},
	{
		emoji: '📡',
		name: 'Satellite antenna',
		keywords: ['realtime', 'sync', 'signal', 'webhook'],
		category: 'tech'
	},
	{ emoji: '🤖', name: 'Robot', keywords: ['ai', 'agent', 'bot', 'automation', 'llm'], category: 'tech' },
	{ emoji: '🔒', name: 'Locked', keywords: ['secure', 'private', 'readonly', 'lock'], category: 'tech' },
	{ emoji: '🔓', name: 'Unlocked', keywords: ['open', 'public', 'access'], category: 'tech' },
	{
		emoji: '🔍',
		name: 'Magnifying glass',
		keywords: ['search', 'audit', 'inspect', 'query'],
		category: 'tech'
	},
	{ emoji: '🧬', name: 'DNA', keywords: ['core', 'schema', 'system', 'genetics'], category: 'tech' },
	{ emoji: '🔬', name: 'Microscope', keywords: ['debug', 'research', 'trace', 'analyze'], category: 'tech' },
	{
		emoji: '🛰️',
		name: 'Satellite',
		keywords: ['telemetry', 'monitoring', 'uptime', 'orbit'],
		category: 'tech'
	},
	{
		emoji: '🚨',
		name: 'Police light',
		keywords: ['incident', 'alert', 'oncall', 'outage'],
		category: 'tech'
	},
	{
		emoji: '🧯',
		name: 'Fire extinguisher',
		keywords: ['hotfix', 'incident', 'recovery', 'postmortem'],
		category: 'tech'
	},
	{
		emoji: '🔁',
		name: 'Repeat button',
		keywords: ['cycle', 'sync', 'loop', 'workflow', 'ci'],
		category: 'tech'
	},
	{ emoji: '🧱', name: 'Brick', keywords: ['foundation', 'block', 'component', 'infra'], category: 'tech' },

	// Design & Media (28)
	{
		emoji: '📐',
		name: 'Triangular ruler',
		keywords: ['spec', 'layout', 'grid', 'geometry', 'ux'],
		category: 'design'
	},
	{
		emoji: '🎨',
		name: 'Artist palette',
		keywords: ['design', 'theme', 'brand', 'color', 'ui'],
		category: 'design'
	},
	{ emoji: '🖌️', name: 'Paintbrush', keywords: ['draw', 'style', 'illustration', 'art'], category: 'design' },
	{ emoji: '✏️', name: 'Pencil', keywords: ['edit', 'sketch', 'wireframe', 'draft'], category: 'design' },
	{ emoji: '🖊️', name: 'Pen', keywords: ['write', 'copy', 'sign', 'editorial'], category: 'design' },
	{ emoji: '🖍️', name: 'Crayon', keywords: ['creative', 'color', 'rough', 'sketch'], category: 'design' },
	{
		emoji: '📏',
		name: 'Straight ruler',
		keywords: ['spacing', 'tokens', 'measure', 'system'],
		category: 'design'
	},
	{
		emoji: '🖼️',
		name: 'Framed picture',
		keywords: ['image', 'gallery', 'cover', 'mockup'],
		category: 'design'
	},
	{ emoji: '🎬', name: 'Clapper board', keywords: ['video', 'demo', 'launch', 'media'], category: 'design' },
	{ emoji: '🎥', name: 'Movie camera', keywords: ['record', 'film', 'clip', 'stream'], category: 'design' },
	{
		emoji: '📸',
		name: 'Camera with flash',
		keywords: ['photo', 'screenshot', 'brand', 'shoot'],
		category: 'design'
	},
	{ emoji: '🎧', name: 'Headphone', keywords: ['audio', 'huddle', 'podcast', 'music'], category: 'design' },
	{
		emoji: '🎙️',
		name: 'Studio microphone',
		keywords: ['voice', 'recording', 'interview', 'talk'],
		category: 'design'
	},
	{
		emoji: '🎵',
		name: 'Musical note',
		keywords: ['sound', 'music', 'jingle', 'creative'],
		category: 'design'
	},
	{
		emoji: '🎭',
		name: 'Performing arts',
		keywords: ['persona', 'story', 'brand', 'drama'],
		category: 'design'
	},
	{ emoji: '💎', name: 'Gem stone', keywords: ['polish', 'premium', 'quality', 'token'], category: 'design' },
	{ emoji: '🪄', name: 'Magic wand', keywords: ['polish', 'enhance', 'auto', 'effect'], category: 'design' },
	{ emoji: '🧵', name: 'Thread', keywords: ['weave', 'fabric', 'component', 'thread'], category: 'design' },
	{
		emoji: '🪩',
		name: 'Mirror ball',
		keywords: ['showcase', 'spotlight', 'launch', 'fun'],
		category: 'design'
	},
	{
		emoji: '🌈',
		name: 'Rainbow',
		keywords: ['gradient', 'palette', 'spectrum', 'pride'],
		category: 'design'
	},
	{
		emoji: '🔮',
		name: 'Crystal ball',
		keywords: ['vision', 'concept', 'future', 'preview'],
		category: 'design'
	},
	{
		emoji: '🪪',
		name: 'ID card',
		keywords: ['badge', 'identity', 'sticker', 'token', 'mark'],
		category: 'design'
	},
	{
		emoji: '🎛️',
		name: 'Control knobs',
		keywords: ['controls', 'tweak', 'dial', 'audio', 'ui'],
		category: 'design'
	},
	{
		emoji: '✒️',
		name: 'Black nib',
		keywords: ['typography', 'font', 'calligraphy', 'vector'],
		category: 'design'
	},
	{ emoji: '🔤', name: 'Latin letters', keywords: ['type', 'copy', 'font', 'content'], category: 'design' },
	{
		emoji: '🎚️',
		name: 'Level slider',
		keywords: ['kit', 'slider', 'pattern', 'component'],
		category: 'design'
	},
	{ emoji: '🎴', name: 'Card', keywords: ['deck', 'slides', 'card', 'print'], category: 'design' },
	{
		emoji: '🪡',
		name: 'Sewing needle',
		keywords: ['craft', 'detail', 'stitch', 'tokens'],
		category: 'design'
	},

	// Analytics & Finance (28)
	{
		emoji: '📊',
		name: 'Bar chart',
		keywords: ['analytics', 'metrics', 'kpi', 'report', 'data'],
		category: 'analytics'
	},
	{
		emoji: '📈',
		name: 'Chart increasing',
		keywords: ['growth', 'revenue', 'trend', 'up', 'sales'],
		category: 'analytics'
	},
	{
		emoji: '📉',
		name: 'Chart decreasing',
		keywords: ['churn', 'burn', 'drop', 'trend', 'down'],
		category: 'analytics'
	},
	{ emoji: '🧮', name: 'Abacus', keywords: ['estimate', 'math', 'count', 'points'], category: 'analytics' },
	{
		emoji: '💰',
		name: 'Money bag',
		keywords: ['budget', 'revenue', 'funding', 'finance'],
		category: 'analytics'
	},
	{
		emoji: '💳',
		name: 'Credit card',
		keywords: ['billing', 'payments', 'stripe', 'pricing'],
		category: 'analytics'
	},
	{
		emoji: '💵',
		name: 'Dollar banknote',
		keywords: ['cost', 'salary', 'expense', 'cash'],
		category: 'analytics'
	},
	{
		emoji: '🧾',
		name: 'Receipt',
		keywords: ['invoice', 'expense', 'tax', 'accounting'],
		category: 'analytics'
	},
	{ emoji: '🏦', name: 'Bank', keywords: ['finance', 'treasury', 'legal', 'banking'], category: 'analytics' },
	{ emoji: '🪙', name: 'Coin', keywords: ['token', 'credits', 'cost', 'currency'], category: 'analytics' },
	{
		emoji: '⏱️',
		name: 'Stopwatch',
		keywords: ['latency', 'sla', 'speed', 'benchmark'],
		category: 'analytics'
	},
	{
		emoji: '⌛',
		name: 'Hourglass done',
		keywords: ['duration', 'cycle', 'lead time'],
		category: 'analytics'
	},
	{ emoji: '🔢', name: 'Input numbers', keywords: ['numeric', 'score', 'rank', 'id'], category: 'analytics' },
	{ emoji: '🪜', name: 'Ladder', keywords: ['steps', 'growth', 'scale', 'milestone'], category: 'analytics' },
	{
		emoji: '🏹',
		name: 'Bow and arrow',
		keywords: ['conversion', 'goal', 'kpi', 'aim'],
		category: 'analytics'
	},
	{ emoji: '⚗️', name: 'Alembic', keywords: ['formula', 'ratio', 'blend', 'model'], category: 'analytics' },
	{
		emoji: '💼',
		name: 'Briefcase',
		keywords: ['business', 'sales', 'deal', 'client'],
		category: 'analytics'
	},
	{
		emoji: '🏢',
		name: 'Office building',
		keywords: ['enterprise', 'account', 'customer', 'org'],
		category: 'analytics'
	},
	{
		emoji: '🛍️',
		name: 'Shopping bags',
		keywords: ['commerce', 'retail', 'product', 'market'],
		category: 'analytics'
	},
	{
		emoji: '📣',
		name: 'Megaphone',
		keywords: ['marketing', 'campaign', 'launch', 'funnel'],
		category: 'analytics'
	},
	{
		emoji: '🔭',
		name: 'Telescope',
		keywords: ['vision', 'cohort', 'explore', 'forecast'],
		category: 'analytics'
	},
	{
		emoji: '🗒️',
		name: 'Spiral notepad',
		keywords: ['audit', 'log', 'ledger', 'report'],
		category: 'analytics'
	},
	{ emoji: '💹', name: 'Chart with yen', keywords: ['market', 'forecast', 'finance'], category: 'analytics' },
	{
		emoji: '📆',
		name: 'Tear-off calendar',
		keywords: ['qbr', 'quarter', 'fiscal', 'review'],
		category: 'analytics'
	},
	{
		emoji: '🎲',
		name: 'Game die',
		keywords: ['probability', 'forecast', 'monte carlo'],
		category: 'analytics'
	},
	{
		emoji: '🧲',
		name: 'Magnet',
		keywords: ['acquisition', 'retention', 'lead', 'growth'],
		category: 'analytics'
	},
	{
		emoji: '🛤️',
		name: 'Railway track',
		keywords: ['trajectory', 'pipeline', 'guidance', 'roadmap'],
		category: 'analytics'
	},
	{ emoji: '🏅', name: 'Sports medal', keywords: ['tier', 'reward', 'quota', 'rank'], category: 'analytics' },

	// People & Comms (28)
	{
		emoji: '💬',
		name: 'Speech balloon',
		keywords: ['chat', 'feedback', 'discussion', 'comment'],
		category: 'people'
	},
	{
		emoji: '🤝',
		name: 'Handshake',
		keywords: ['partner', 'client', 'deal', 'agreement', 'team'],
		category: 'people'
	},
	{
		emoji: '🧠',
		name: 'Brain',
		keywords: ['knowledge', 'thinking', 'research', 'ai', 'mental'],
		category: 'people'
	},
	{
		emoji: '🎉',
		name: 'Party popper',
		keywords: ['celebrate', 'launch', 'retro', 'kudos', 'win'],
		category: 'people'
	},
	{
		emoji: '👋',
		name: 'Waving hand',
		keywords: ['welcome', 'onboarding', 'hello', 'intro'],
		category: 'people'
	},
	{
		emoji: '🙌',
		name: 'Raising hands',
		keywords: ['kudos', 'hooray', 'teamwork', 'praise'],
		category: 'people'
	},
	{ emoji: '👍', name: 'Thumbs up', keywords: ['approve', 'ok', 'yes', 'agree'], category: 'people' },
	{
		emoji: '👏',
		name: 'Clapping hands',
		keywords: ['applause', 'win', 'shipped', 'congrats'],
		category: 'people'
	},
	{ emoji: '❤️', name: 'Red heart', keywords: ['love', 'favorite', 'culture', 'care'], category: 'people' },
	{ emoji: '💙', name: 'Blue heart', keywords: ['trust', 'support', 'calm'], category: 'people' },
	{ emoji: '💜', name: 'Purple heart', keywords: ['gratitude', 'community', 'brand'], category: 'people' },
	{
		emoji: '🤩',
		name: 'Star-struck',
		keywords: ['delight', 'excited', 'wow', 'feedback'],
		category: 'people'
	},
	{
		emoji: '🧑‍💻',
		name: 'Technologist',
		keywords: ['developer', 'engineer', 'coder', 'team'],
		category: 'people'
	},
	{ emoji: '🧑‍🎨', name: 'Artist', keywords: ['designer', 'creative', 'maker'], category: 'people' },
	{ emoji: '🧑‍🔬', name: 'Scientist', keywords: ['researcher', 'data', 'lab'], category: 'people' },
	{
		emoji: '🧑‍🏫',
		name: 'Teacher',
		keywords: ['training', 'mentorship', 'education', 'enablement'],
		category: 'people'
	},
	{
		emoji: '👥',
		name: 'Busts in silhouette',
		keywords: ['team', 'group', 'members', 'people', 'hr'],
		category: 'people'
	},
	{
		emoji: '🗣️',
		name: 'Speaking head',
		keywords: ['talk', 'presentation', 'townhall', 'voice'],
		category: 'people'
	},
	{
		emoji: '💭',
		name: 'Thought balloon',
		keywords: ['reflection', 'retro', 'idea', 'note'],
		category: 'people'
	},
	{ emoji: '🗨️', name: 'Left speech bubble', keywords: ['thread', 'reply', 'message'], category: 'people' },
	{
		emoji: '🎓',
		name: 'Graduation cap',
		keywords: ['academy', 'onboarding', 'learning', 'course'],
		category: 'people'
	},
	{
		emoji: '🫶',
		name: 'Heart hands',
		keywords: ['support', 'community', 'wellness', 'care'],
		category: 'people'
	},
	{
		emoji: '🤗',
		name: 'Hugging face',
		keywords: ['friendly', 'welcome', 'help', 'kind'],
		category: 'people'
	},
	{
		emoji: '☕',
		name: 'Hot beverage',
		keywords: ['coffee', 'casual', 'sync', '1on1', 'break'],
		category: 'people'
	},
	{ emoji: '🍕', name: 'Pizza', keywords: ['social', 'lunch', 'team', 'event'], category: 'people' },
	{
		emoji: '🎁',
		name: 'Wrapped gift',
		keywords: ['perks', 'bonus', 'release', 'reward'],
		category: 'people'
	},
	{ emoji: '🎈', name: 'Balloon', keywords: ['birthday', 'event', 'anniversary', 'fun'], category: 'people' },
	{
		emoji: '💌',
		name: 'Love letter',
		keywords: ['newsletter', 'thanks', 'customer', 'love'],
		category: 'people'
	},

	// Nature, Travel & Vibes (30)
	{
		emoji: '🌿',
		name: 'Herb',
		keywords: ['green', 'growth', 'fresh', 'wellness', 'nature'],
		category: 'nature'
	},
	{
		emoji: '🔥',
		name: 'Fire',
		keywords: ['hot', 'urgent', 'priority', 'trending', 'launch'],
		category: 'nature'
	},
	{
		emoji: '🌍',
		name: 'Globe Europe-Africa',
		keywords: ['global', 'world', 'remote', 'earth'],
		category: 'nature'
	},
	{
		emoji: '🌟',
		name: 'Glowing star',
		keywords: ['star', 'featured', 'best', 'highlight'],
		category: 'nature'
	},
	{ emoji: '⭐', name: 'Star', keywords: ['favorite', 'rating', 'bookmark'], category: 'nature' },
	{
		emoji: '☀️',
		name: 'Sun',
		keywords: ['morning', 'daily', 'energy', 'summer', 'bright'],
		category: 'nature'
	},
	{
		emoji: '🌙',
		name: 'Crescent moon',
		keywords: ['night', 'dark', 'evening', 'sleep', 'focus'],
		category: 'nature'
	},
	{ emoji: '🌊', name: 'Water wave', keywords: ['ocean', 'flow', 'calm', 'sync'], category: 'nature' },
	{
		emoji: '🏔️',
		name: 'Snow-capped mountain',
		keywords: ['peak', 'vision', 'summit', 'challenge'],
		category: 'nature'
	},
	{
		emoji: '🌲',
		name: 'Evergreen tree',
		keywords: ['forest', 'evergreen', 'sustained', 'nature'],
		category: 'nature'
	},
	{
		emoji: '🌱',
		name: 'Seedling',
		keywords: ['seed', 'early', 'idea', 'startup', 'grow'],
		category: 'nature'
	},
	{
		emoji: '🍃',
		name: 'Leaf fluttering',
		keywords: ['light', 'clean', 'eco', 'sustainability'],
		category: 'nature'
	},
	{
		emoji: '🌸',
		name: 'Cherry blossom',
		keywords: ['spring', 'design', 'calm', 'flower'],
		category: 'nature'
	},
	{ emoji: '🌻', name: 'Sunflower', keywords: ['warm', 'bright', 'summer', 'happy'], category: 'nature' },
	{ emoji: '🍁', name: 'Maple leaf', keywords: ['autumn', 'fall', 'q3', 'warm'], category: 'nature' },
	{ emoji: '❄️', name: 'Snowflake', keywords: ['winter', 'freeze', 'cold', 'q4'], category: 'nature' },
	{ emoji: '☄️', name: 'Comet', keywords: ['speed', 'space', 'impact', 'launch'], category: 'nature' },
	{
		emoji: '🪐',
		name: 'Ringed planet',
		keywords: ['space', 'orbit', 'universe', 'explore'],
		category: 'nature'
	},
	{
		emoji: '🌌',
		name: 'Milky way',
		keywords: ['night', 'sky', 'focus', 'space', 'dark'],
		category: 'nature'
	},
	{ emoji: '🍀', name: 'Four leaf clover', keywords: ['luck', 'bonus', 'green'], category: 'nature' },
	{ emoji: '🏝️', name: 'Desert island', keywords: ['pto', 'vacation', 'ooo', 'travel'], category: 'nature' },
	{ emoji: '✈️', name: 'Airplane', keywords: ['travel', 'trip', 'flight', 'offsite'], category: 'nature' },
	{
		emoji: '🗺️',
		name: 'World map',
		keywords: ['roadmap', 'atlas', 'territory', 'region'],
		category: 'nature'
	},
	{ emoji: '⛺', name: 'Tent', keywords: ['retreat', 'offsite', 'camp', 'team'], category: 'nature' },
	{ emoji: '🌅', name: 'Sunrise', keywords: ['dawn', 'start', 'kickoff', 'morning'], category: 'nature' },
	{ emoji: '🌇', name: 'Sunset', keywords: ['wrap', 'evening', 'city', 'close'], category: 'nature' },
	{
		emoji: '🦋',
		name: 'Butterfly',
		keywords: ['transform', 'migrate', 'evolution', 'change'],
		category: 'nature'
	},
	{ emoji: '🐝', name: 'Honeybee', keywords: ['busy', 'swarm', 'teamwork', 'hive'], category: 'nature' },
	{ emoji: '🦊', name: 'Fox', keywords: ['clever', 'mascot', 'fast', 'agile'], category: 'nature' },
	{ emoji: '🦉', name: 'Owl', keywords: ['wisdom', 'night', 'review', 'mentor'], category: 'nature' }
] as const

// Deduplicate emojis while preserving catalog order so React keys and random selection stay unique.
const seenEmojis = new Set<string>()
export const UNIQUE_ICON_CATALOG: readonly IconCatalogEntry[] = ICON_CATALOG.filter((entry) => {
	if (seenEmojis.has(entry.emoji)) return false
	seenEmojis.add(entry.emoji)
	return true
})

/** Flat list of unique curated emoji strings (backward-compatible export). */
export const CURATED_ICONS: readonly string[] = UNIQUE_ICON_CATALOG.map((entry) => entry.emoji)

/** Filter catalog entries by search query and optional category. */
export function filterIconCatalog(
	query: string,
	category: IconCategoryId | 'all'
): readonly IconCatalogEntry[] {
	const needle = query.trim().toLowerCase()
	return UNIQUE_ICON_CATALOG.filter((entry) => {
		if (category !== 'all' && entry.category !== category) return false
		if (!needle) return true
		return (
			entry.emoji === needle ||
			entry.name.toLowerCase().includes(needle) ||
			entry.keywords.some((kw) => kw.toLowerCase().includes(needle))
		)
	})
}

/** Pick a random icon from the curated catalog, avoiding the current icon when possible. */
export function pickRandomIcon(currentIcon: string | null): string {
	const pool = currentIcon
		? UNIQUE_ICON_CATALOG.filter((entry) => entry.emoji !== currentIcon)
		: UNIQUE_ICON_CATALOG
	const list = pool.length > 0 ? pool : UNIQUE_ICON_CATALOG
	const idx = Math.floor(Math.random() * list.length)
	return list[idx]?.emoji ?? '📘'
}
