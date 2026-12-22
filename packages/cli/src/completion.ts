// Shell completion script generator (P2-5). Pure string builders — no runtime
// dependency and no network access.
import { ALIASES } from './aliases'
import { GENERATED_TOOLS } from './generated/commands'

export const COMPLETION_SHELLS = ['bash', 'zsh', 'fish', 'powershell'] as const
export type CompletionShell = (typeof COMPLETION_SHELLS)[number]

function topLevelCommands(): string[] {
	const names = new Set<string>([
		'login',
		'logout',
		'whoami',
		'workspace',
		'queue',
		'tool',
		'approvals',
		'completion',
		'help'
	])
	for (const key of Object.keys(ALIASES)) names.add(key.split(' ')[0] as string)
	return [...names].sort()
}

function subcommandsFor(top: string): string[] {
	const subs = new Set<string>()
	for (const key of Object.keys(ALIASES)) {
		const [first, second] = key.split(' ')
		if (first === top && second) subs.add(second)
	}
	return [...subs].sort()
}

export function completionScript(shell: CompletionShell): string {
	const commands = topLevelCommands()
	const tools = GENERATED_TOOLS.map((t) => t.name)
	switch (shell) {
		case 'bash': {
			const cases = commands
				.map((cmd) => {
					const subs = subcommandsFor(cmd)
					const words = subs.length > 0 ? [cmd, ...subs] : [cmd]
					return `    ${cmd}) COMPREPLY=( $(compgen -W "${words.join(' ')}" -- "$cur") ) ;;`
				})
				.join('\n')
			return `# bash completion for huriro
_huriro_completions() {
  local cur prev cmd
  COMPREPLY=()
  cur="\${COMP_WORDS[COMP_CWORD]}"
  cmd="\${COMP_WORDS[1]}"
  if [[ "$cmd" == "tool" ]]; then
    COMPREPLY=( $(compgen -W "${tools.join(' ')}" -- "$cur") )
    return 0
  fi
  if [[ $COMP_CWORD -eq 1 ]]; then
    COMPREPLY=( $(compgen -W "${commands.join(' ')}" -- "$cur") )
    return 0
  fi
  case "$cmd" in
${cases}
  esac
}
complete -F _huriro_completions huriro
`
		}
		case 'zsh': {
			const commandsList = commands.join(' ')
			return `#compdef huriro
_huriro() {
  local -a commands tools
  commands=(${commandsList})
  tools=(${tools.join(' ')})
  if (( CURRENT == 2 )); then
    _describe 'command' commands
    return
  fi
  if [[ "\${words[2]}" == "tool" ]]; then
    _describe 'tool' tools
    return
  fi
  case "\${words[2]}" in
${commands
	.map((cmd) => {
		const subs = subcommandsFor(cmd)
		return subs.length > 0 ? `    ${cmd}) _values 'subcommand' ${subs.join(' ')} ;;` : `    ${cmd}) ;;`
	})
	.join('\n')}
  esac
}
compdef _huriro huriro
`
		}
		case 'fish': {
			const lines = [
				'# fish completion for huriro',
				`complete -c huriro -n "__fish_use_subcommand" -a "${commands.join(' ')}"`,
				`complete -c huriro -n "__fish_seen_subcommand_from tool" -a "${tools.join(' ')}"`
			]
			for (const cmd of commands) {
				const subs = subcommandsFor(cmd)
				if (subs.length > 0) {
					lines.push(`complete -c huriro -n "__fish_seen_subcommand_from ${cmd}" -a "${subs.join(' ')}"`)
				}
			}
			return `${lines.join('\n')}\n`
		}
		case 'powershell': {
			const toolList = tools.map((t) => `'${t}'`).join(',')
			const commandList = commands.map((c) => `'${c}'`).join(',')
			return `# PowerShell completion for huriro
Register-ArgumentCompleter -Native -CommandName huriro -ScriptBlock {
  param($wordToComplete, $commandAst, $cursorPosition)
  $elements = $commandAst.CommandElements
  $commands = @(${commandList})
  $tools = @(${toolList})
  $candidates = if ($elements.Count -ge 2 -and $elements[1].Value -eq 'tool') { $tools } else { $commands }
  $candidates | Where-Object { $_ -like "$wordToComplete*" } | ForEach-Object {
    [System.Management.Automation.CompletionResult]::new($_, $_, 'ParameterValue', $_)
  }
}
`
		}
	}
}

export function isCompletionShell(value: string): value is CompletionShell {
	return (COMPLETION_SHELLS as readonly string[]).includes(value)
}
