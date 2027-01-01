# team

Models that work together. You describe roles, steps, checks and limits as a workflow; yena runs it. No provider and no way of
working is built in: any installed provider that can do a role's work may do it, and the examples are only a start.

| | |
|---|---|
| Category | `integration` |
| Commands | `team` |
| Skills | [team](skills/team/SKILL.md), how an assistant runs a workflow; [workflow](skills/workflow/SKILL.md), how it makes one |
| Depends on | `core`, `chat`; `monitor` for scripts (optional) |
| Data | `<data>/workflows`, `history`, `guides`, `limits.json` (exported); `drafts`, `runs`, `stats` (not exported) |
| Format | [docs/workflow.md](docs/workflow.md) |

## Your chat as the advisor

```
team example company
team save company
team lead company --project app
```

After one yes your chat gives work to managers and coders itself and stays free to talk with you. The panel above the
conversation shows who does what. How the advisor, managers and coders behave is in files you edit: `team guides`.

## Start a workflow with steps

```
team example build
team try build
team save build
team run build "Add a dark theme" --project app --files f1
```

Or say it in words: `team edit "a plan first, then the change, then a review by another model"`. A chat of its own makes the
draft, tries it, and shows you the change before it saves.

## How a run goes

- Each step works in a chat of its own, a subchat of yours. Their questions and permissions come to your chat.
- A role with `gives` leads: it gives parts of its work to other roles, on as many levels as your limits allow.
- Work sees its own project only. Whoever gives it opens other projects and knowledge by name (`--read`, `--know`);
  `team access` lists the sets that served before, to give again with `--like`. [More](docs/workflow.md#what-the-work-sees)
- Reports go one level up and are short. `team read <run> <work>` has the whole text.
- `--files` sends files along (ids of the `files` module) to the steps that get the request. What a chat draws comes back the
  same way: its report names the ids.
- A model at your limit of the day (`usage limit`) or signed out is passed over for the next one the workflow allows.
- A question goes up one level at a time and stays where it can be decided; `team journal` shows who decided what, and why.
- Chats stay for remarks until the work is accepted at the top, and then the whole branch closes.
- `team stats` compares the models of each role: how often work was good at once, its tokens, and where its time went.
- With a sign-in that takes only what you write (the Grok login), yena asks you before work goes back to that chat, and the
  chat cannot lead. With an API key it can do both.
- Steps with `"project": true` share one git worktree; those at once that write, and parts a leader gives, get their own. yena
  merges nothing by itself: a leader with `bash` merges the branches of its people.

## What asks you first

An assistant's `save`, `back`, `remove`, `run`, `resume` and `limits set` show you what they would do and wait for your yes. A
chat that does work of a run cannot change workflows or limits, start runs, or give more tools, folders or knowledge than it has.

Chats of a run keep the permission mode of yours, so what asks you there asks you here too.
