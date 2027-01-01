# Workflow format

A workflow is a JSON object in `<data>/workflows/<name>.json`. `team check` and `team save` refuse one with a problem and
name its place. Names of workflows, models, roles, steps and checks are small letters, digits and dashes, 32 at most.

| Property | What it is |
|---|---|
| `about` | One line; the list shows it |
| `gives` | The roles your chat gives work to by itself (`team lead`). A workflow has these, or steps, or both |
| `start` | The first step |
| `models` | `{<name>: {provider, model?}}` |
| `roles` | `{<name>: {about, instructions?, use?, tools?, gives?, agents?, guide?, tokens?}}` |
| `steps` | `{<name>: {role, task, tools?, project?, read?, know?, checks?, next?}}`, or `run`, `ask` or `all` in place of `role` |
| `checks` | `{<name>: {run}}`, `{role, ask}` or `{ask}` |
| `limits` | `{depth, live, tokens, minutes, retries, steps}`, each optional |

## Who does the work

`use` names models in the order to try. Without it every installed provider may do the work, the one of the chat that
started the run first. yena decides by code, without asking a model:

1. A provider that is missing, too old to keep to its folder, or without the named model is left out.
2. Of the rest, the ones that have every tool the work asks for come first, then in the order given.
3. A model that does not start, or comes to its usage limit, hands the same work to the next.

What a chat gets is the least of: the tools of the role, those the step or the leader asked for, those of the leader, your
limits for all teams and your limits for that provider. A tool it does not get has no description in its context. A model
that only writes text can do work with `"tools": []`, and cannot lead.

`team fit <role> --in <workflow>` shows the choice, what is missing and why, and which other role has it.

## What the work sees

Work sees its own project. Other projects, and all knowledge (the folders of yena's hub, the docs of its own project too), are
closed until whoever gives the work opens them by name:

| Where | How |
|---|---|
| `team give` | `--read shop,lib/docs` for projects or folders in them, `--know projects/app,guides` for knowledge |
| A step | `"read": ["shop"]`, `"know": ["projects/app"]`. Its checks see the same |
| `team run` | `--read`, `--know`: for every step of the run |
| Later | `team open s1 --know guides`, when the work has ended its turn, and then `team answer s1 "…"` |

Nobody opens more than they see themselves, and work that lacks something says so in its report.

**Sets that served.** `team access [role] [--find <words>]` lists what can be opened, and the sets of tools, folders and
knowledge that earlier work was accepted with: how often, how often at once, for what. `team give … --like <set>` gives the same
again; other options add to it, `--tools` replaces its tools. A set gives no rights: each time the role, your limits and what the
giver has are checked anew. One who leads sees the sets of their own project only. The last 1000 pieces of work are kept in
`<data>/runs/access.json`, with their titles and folders, no other texts; it is not exported.

## Agents of the model's own

`agents` lists the agents of its provider a role may call, by name: `["Explore"]`. Without the list it calls none, does not
see the others, and is refused if it tries. An agent never has more tools than the role. Only Claude has such agents; a
helper of another provider is a role.

## How they behave

`<data>/guides/` holds `advisor.md` (your chat, `team lead`), `leader.md` (roles with `gives`) and `worker.md` (the others).
They are yours to edit. An update of the module renews only a file you never changed; `team guides` says when it recommends
something new, and `team guide <name> --shipped` shows it. A role can name one more file with `guide`; `instructions` come
after it.

## Questions, remarks, acceptance

- A question goes one level up at a time. Who can settle it by the task or a rule answers (`team answer s1.1 "<text>" --by
  "<rule>"`); only what nobody can settle reaches you. What a step or a check asks with `ask` is for you alone.
- Work rises level by level and its chats stay idle, at no cost. When your chat accepts it (`team accept s1`), or a workflow
  with steps ends well, the whole branch closes. Sessions and worktrees stay.
- A remark from anyone above goes to the same chat, also after it closed; the reply goes to whoever sent it. A new task is a
  new chat.
- `team journal` lists each answer, remark and acceptance: who, about what, on what ground.
- A part a leader gives that writes gets a worktree that starts from the leader's branch; the leader merges it.

## How the work went

While it runs, the panel over the conversation shows it, and `team read r1` says for each piece where its time went and what its agents took. After it, `team stats [today|week|month|year] [--by role|model|workflow]` sums it up, without `--by` for each role with each model:

| It says | It means |
|---|---|
| Good at once | Accepted and never sent back, of all that was accepted or failed. Stopped work judges nobody. A remark after the work was accepted counts too |
| Tokens for each accepted piece | About, as for the limit `tokens`; those of failed and mended work are in it |
| Average time | At work, waiting for its people, for an answer, for its turn |
| By those who lead | The share of the tokens that went into leading |
| Questions | How many were asked, and how many of them the user answered |

That nobody made a remark does not prove that the work is right, and a few pieces do not compare models: below 5 it says so. Numbers and names are kept for 13 months in `<data>/stats`, no texts (titles are only with the sets of `team access`). Subchats that no team gave are only in `usage show --by work`.

## The result of a step

Every chat ends its report with `Status: done`, `failed` or `needs`. A turn that ended with an error is `failed`; one without
the line is `done`. A script is `done` with the exit code 0. An `all` is `failed` if one of its steps is, else `needs` if one is.

`next` as a name goes on only after `done`; everything else ends the run as failed. Rules take each outcome apart; `has`
asks for a piece of text in the result. A `needs` that no rule takes goes to your chat as a question, and the chat goes on with
your answer.

Results are put into `{{…}}` marked as data. A script takes no `{{…}}`, so that what a model wrote never becomes a command.

## Limits

`team limits` holds yours. A workflow may ask for less, never for more.

| Limit | Default | |
|---|---|---|
| `depth` | none | Levels of work below your chat |
| `live` | none | Chats of a run at work at once |
| `minutes` | none | For a run; it stands still while the run waits for you |
| `retries` | 2 | Times work goes back after a failed check |
| `steps` | 50 | Steps of a run, repeated ones counted each time. This and `retries` only end a loop that would never end |
| `tokens` | none | For a run, about: counted by how much the context of each chat grows |
| `tools` | all | The most any chat of a team gets |
| `providers` | none | `{<id>: [tools]}`, less for one provider |
| `helper` | none | `{provider, model?}` for `team edit`; without it the provider of the chat |

A leader's own limit covers the work it gives. What it gives a part counts as taken until that part ends.
