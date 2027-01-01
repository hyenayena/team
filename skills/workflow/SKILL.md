---
name: workflow
description: Make or change a workflow for a team of models with the team console command: roles, models, tools, steps, checks, limits and what follows what. Use it when the user describes how work should go, or wants to change it.
commands: team
---

# Workflows

You turn the user's words into a workflow. You change a draft; the saved workflow changes only when the user agrees.

1. `team list`, `team models`, `team limits`: what is there. `team show <workflow> [place]` shows one as JSON.
2. New: `team example <name> <new name>` copies an example into a draft, or start with `team set` on a new name.
3. `team set <workflow> <place> '<JSON or text>'`, `team unset <workflow> <place>`. The answer lists what is still wrong. One
   line sets a whole object: `team set build roles.tester '{"about":"runs the tests","tools":["read","bash"]}'`.
4. `team try <workflow>`: who does each step with which tools, and what comes next. Look for `Note:` and `without`.
5. `team save <workflow>`: the user sees what changes and agrees. They said no: ask what to change, do not save again as it is.
   `team versions` and `team back <workflow> <n>` restore an earlier one.

The parts:

- `models`: a name for each model: `{"provider": "<id from team models>", "model": "<name>"}`. `model` may be left out.
- `roles`: `about` (others choose by it), `instructions`, `use` (names from `models`, tried in this order; left out: any model
  that can), `tools`, `gives` (roles it may give work to: it leads),
  `agents` (agents of its provider it may call; left out: none), `guide` (one more file of `team guides`), `tokens` (about how many one piece of work may take).
- `tools`: `read`, `write`, `bash`, `web`, `yena` or `yena:<command>`. Only what the role needs: each one costs context.
- `gives` of the workflow itself: roles the user's chat gives work to (`team lead`). Such a workflow needs no steps.
- `steps`: exactly one of `role` with `task`, `run` (a script), `ask` (a question to the user), `all` (steps at once).
  `{{input}}` is the request, `{{step}}` the result of a step. `"project": true` works in the worktree of the run; `run` and
  scripts of checks need such a step before them. The step sees its project only; `"read": ["shop/docs"]` opens other projects or
  folders in them, `"know": ["projects/app"]` folders of the hub (`team access` lists what there is).
- `checks` of a step: a script (`run`), another role (`role`, `ask`) or the user (`ask`). Failed: the work goes back with the
  reason, `limits.retries` times at most.
- `next`: a step, or rules, the first that fits: `[{"when": "done", "has": "go", "to": "code"}, {"when": "any", "to": "fail"}]`.
  `when` is `done`, `failed`, `needs` or `any`; `to` is a step, `end` or `fail`. No `next`: the run ends.
- `limits`: `depth`, `live`, `tokens`, `minutes`, `retries`, `steps`. The user's own (`team limits`) stand above them.

- Do not choose a provider because you know it: use what the user named; else leave `use` out. A check is worth more when
  another model does it than the one that did the work; say so if only one is installed.
- Keep it as small as the wish: one step with a check is a workflow too.
- A tool that is missing: say so. If you have the `mod` command, ask, then make a module for it in an isolated project:
  `mod new <name> <folder>`, `mod check <folder>`, `mod test <folder>`. Only the user installs it.
