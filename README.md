# opencode-gh-wrap

Exposes a single `github` tool that runs the GitHub CLI (`gh`) and returns its
output — with the token kept **out of the shell environment** of the agent's
terminal.

## Why

`gh` normally authenticates via `GH_TOKEN` or `~/.config/gh`. Putting the token
in the shell environment exposes it to every command the agent runs (`env`,
`/proc`). This plugin instead reads the token inside the OpenCode **server**
process and injects it only into the spawned `gh` process, so the agent's shell
never sees it.

## Install

```jsonc
{
  "plugins": [
    {
      "package": "./plugins/gh-wrap",
      "options": {
        "tokenCommand": ["cat", "/home/me/.config/opencode/github.token"],
        "deny": [
          "pr merge",
          "repo delete", "repo archive",
          "release delete",
          "secret set", "secret delete",
          "auth logout"
        ],
        "denyApiMethods": ["DELETE"]
      }
    }
  ]
}
```

Or from a published package:

```jsonc
{ "plugins": [{ "package": "opencode-gh-wrap", "options": { "tokenCommand": ["cat", "/path/to/token"] } }] }
```

## Options

| Option | Type | Default | Meaning |
| --- | --- | --- | --- |
| `tokenCommand` | `string[]` | — | Command whose stdout is the token (same shape as an identity `command`). Required. |
| `deny` | `string[]` | `[]` | Subcommand prefixes to block, matched by whole tokens (`"pr merge"` blocks `gh pr merge …`). |
| `allow` | `string[]` | `[]` | Prefixes that override `deny`. |
| `default` | `"allow" \| "deny"` | `"allow"` | Effect for commands matched by neither list. |
| `denyApiMethods` | `string[]` | `["DELETE"]` | HTTP methods blocked for `gh api` (found anywhere in the command). |

## Tool

```
github({ args: ["pr", "view", "123"] })
github({ args: ["issue", "list", "-R", "owner/repo"] })
github({ args: ["api", "user", "--jq", ".login"] })
```

The repository is inferred from the working directory unless you pass
`-R owner/repo`.

## Reload

Plugin **options are read once at `setup`**. After editing them in
`opencode.jsonc`, reload so the plugin re-runs `setup`:

```bash
opencode reload
```

## License

MIT
