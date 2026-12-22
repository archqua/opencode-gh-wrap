// opencode-gh-wrap
//
// Exposes a single `github` tool that runs the GitHub CLI (`gh`) and returns
// its output. The token is obtained by running a command (option
// `tokenCommand`) inside the OpenCode server process, so it never enters the
// shell environment of the agent's terminal.
//
// The plugin is generic: every rule comes from options, nothing user-specific
// lives in code.
//
// Options:
//   tokenCommand    command whose stdout is the token (same shape as an
//                   identity "command"), e.g. ["cat", "/path/to/token"].
//   deny            subcommand prefixes to block, e.g. "pr merge";
//                   matched by tokens: ["pr","merge",...] -> "pr merge".
//   allow           prefixes that override `deny`.
//   default         "allow" | "deny" for unmatched commands (default "allow").
//   denyApiMethods  HTTP methods blocked for `gh api` (default ["DELETE"]);
//                   the method is found anywhere in the command (-X/--method).

import { Plugin } from "@opencode/plugin"
import { spawnSync } from "node:child_process"

interface Options {
  tokenCommand?: string[]
  deny?: string[]
  allow?: string[]
  default?: "allow" | "deny"
  denyApiMethods?: string[]
}

/** Does `tokens` start with the whole-token prefix `prefix`? */
function prefixMatch(tokens: string[], prefix: string): boolean {
  const p = prefix.trim().split(/\s+/).filter(Boolean)
  if (p.length === 0 || p.length > tokens.length) return false
  for (let i = 0; i < p.length; i++) if (tokens[i] !== p[i]) return false
  return true
}

/** HTTP method of `gh api ...` (-X/--method anywhere), else undefined. */
function apiMethod(tokens: string[]): string | undefined {
  if (tokens[0] !== "api") return undefined
  for (let i = 1; i < tokens.length; i++) {
    const t = tokens[i]
    if (t === "-X" || t === "--method") return tokens[i + 1]?.toUpperCase()
    if (t.startsWith("--method=")) return t.slice("--method=".length).toUpperCase()
  }
  return undefined
}

export default Plugin.define({
  id: "gh-wrap",
  setup(ctx) {
    const opts = (ctx.options ?? {}) as Options

    // Obtain the token by running the configured command.
    let token: string | undefined
    if (Array.isArray(opts.tokenCommand) && opts.tokenCommand.length > 0) {
      const cmd = opts.tokenCommand
      const r = spawnSync(cmd[0], cmd.slice(1), { encoding: "utf8" })
      if (!r.error && r.status === 0) token = (r.stdout ?? "").trim()
    }
    if (!token) return

    const deny = Array.isArray(opts.deny) ? opts.deny : []
    const allow = Array.isArray(opts.allow) ? opts.allow : []
    const fallback: "allow" | "deny" = opts.default ?? "allow"
    const denyApiMethods = (Array.isArray(opts.denyApiMethods) ? opts.denyApiMethods : ["DELETE"]).map((m) =>
      m.toUpperCase(),
    )

    const cwd: string = ctx.location?.directory ?? process.cwd()

    function decide(tokens: string[]): { ok: boolean; reason?: string } {
      if (allow.some((p) => prefixMatch(tokens, p))) return { ok: true }
      const hit = deny.find((p) => prefixMatch(tokens, p))
      if (hit) return { ok: false, reason: `\`gh ${hit}\` is blocked by policy` }
      const m = apiMethod(tokens)
      if (m && denyApiMethods.includes(m)) return { ok: false, reason: `raw \`gh api\` ${m} is blocked by policy` }
      return { ok: fallback === "allow" }
    }

    ctx.tool.transform((editor) => {
      editor.add({
        name: "github",
        description:
          "Run a GitHub CLI (`gh`) command and return its output. " +
          'Pass the arguments after `gh`, e.g. ["pr","view","123"] or ["api","user"]. ' +
          "Repository is inferred from the working directory unless you pass `-R owner/repo`.",
        input: {
          type: "object",
          properties: {
            args: {
              type: "array",
              items: { type: "string" },
              description: 'Arguments for gh, e.g. ["issue","list"]',
            },
          },
          required: ["args"],
          additionalProperties: false,
        },
        options: { codemode: true },
        execute: async (input: unknown) => {
          const args = (input as { args?: string[] })?.args ?? []
          if (!Array.isArray(args) || args.length === 0) {
            return { content: "Provide `args`: the arguments to pass to gh." }
          }

          const decision = decide(args)
          if (!decision.ok) {
            return {
              content:
                `Refused: ${decision.reason}. ` +
                `This action is reserved for the user. Ask them to run it, ` +
                `or adjust the plugin's \`deny\`/\`allow\` options if that is wrong.`,
            }
          }

          const res = spawnSync("gh", args, {
            cwd,
            encoding: "utf8",
            maxBuffer: 32 * 1024 * 1024,
            env: {
              ...process.env,
              GH_TOKEN: token,
              GITHUB_TOKEN: token,
              GH_PAGER: "cat",
              GH_PROMPT_DISABLED: "1",
              NO_COLOR: "1",
            },
          })
          if (res.error) return { content: `gh failed to start: ${String(res.error)}` }
          const out = `${res.stdout ?? ""}${res.stderr ?? ""}`.trim()
          return { content: out || `(gh exited with code ${res.status})` }
        },
      })
    })
  },
})
