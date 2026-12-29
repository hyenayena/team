# Workflow format

A workflow is a JSON object in `<data>/workflows/<name>.json`. `team check` and `team save` refuse one with a problem and
name its place. Names of workflows, models, roles, steps and checks are small letters, digits and dashes, 32 at most.

| Property | What it is |
|---|---|
| `about` | One line; the list shows it |
| `start` | The first step |
| `models` | `{<name>: {provider, model?}}` |
| `roles` | `{<name>: {about, instructions?, use?, tools?, gives?, tokens?}}` |
| `steps` | `{<name>: {role, task, tools?, project?, checks?, next?}}`, or `run`, `ask` or `all` in place of `role` |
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

## The result of a step

Every chat ends its report with `Status: done`, `failed` or `needs`. A turn that ended with an error is `failed`; one without
the line is `done`. A script is `done` with the exit code 0. An `all` is `failed` if one of its steps is, else `needs` if one is.

`next` as a name goes on only after `done`; everything else ends the run as failed. Rules take each outcome apart; `has`
asks for a piece of text in the result. A `needs` that no rule takes goes to you as a question, and the chat goes on with
your answer.

Results are put into `{{…}}` marked as data. A script takes no `{{…}}`, so that what a model wrote never becomes a command.

## Limits

`team limits` holds yours. A workflow may ask for less, never for more.

| Limit | Default | |
|---|---|---|
| `depth` | 3 | Levels of work below your chat |
| `live` | 6 | Chats of a run at work at once |
| `minutes` | 120 | For a run; it stands still while the run waits for you |
| `retries` | 2 | Times work goes back after a failed check |
| `steps` | 50 | Steps of a run, repeated ones counted each time |
| `tokens` | none | For a run, about: counted by how much the context of each chat grows |
| `tools` | all | The most any chat of a team gets |
| `providers` | none | `{<id>: [tools]}`, less for one provider |
| `helper` | none | `{provider, model?}` for `team edit`; without it the provider of the chat |

A leader's own limit covers the work it gives. What it gives a part counts as taken until that part ends.
