# Project overview (Paperclip plugin)

Plugin key `mzaferyahsi.portfolio`. A read-only, plain-language management view of each project, plus a rollup of all projects. It changes nothing in Paperclip.

## Where it appears

- **Project page, "Overview" tab.** Per project: header (name, description, status, lead, target date, goal), key numbers, features by status, risks, delivery trend, recently delivered.
- **Left menu, under each project: "Overview".** Opens that project's Overview tab.
- **Left menu: "Projects overview"** (page `/portfolio`). One row per project with the same top-line numbers, each linking to the project's Overview.

The host has no tab strip entry for project plugin tabs: the tab is reached by the URL `/<company>/projects/<project>?tab=plugin:mzaferyahsi.portfolio:project-overview-tab`. The sidebar link and the portfolio rows use exactly that address.

## What it shows

- **Features** are top-level tasks of the project. Chats ("Chat with ...", conversation tasks) and routine, watch, watchdog, plugin-approval and other system-generated tasks are left out, together with their sub-tasks. A task whose parent is not visible to the plugin counts as top-level.
- **Status groups:** Planned (backlog, to do), Active (in progress, in review), Blocked, Delivered (done, newest first), Cancelled. Counts on each tab; filter by priority, owner and text; sort by priority, last activity or progress.
- **Per feature:** ID, title, status, priority, owner, progress (finished of all sub-tasks at any depth, cancelled ones ignored), last activity (own or any sub-task), first blocker if blocked, goal. Expand to see its sub-tasks.
- **Key numbers:** features, delivered, in progress, planned, blocked, cancelled; % complete (delivered / features not cancelled); tasks done in the last 7 and 30 days; median cycle time (created to done, last 30 days); oldest active item.
- **Risks:** blocked for more than 24 hours; active with no activity for 48 hours; critical or high priority and not finished; features with no owner.
- **Delivery trend:** tasks completed per week (bars) and created per week (line), last 8 weeks.
- **Recently delivered:** the last 10 finished features and tasks.

The page refreshes every 60 seconds, only while the browser tab is visible. Loading, empty and error states are written in plain language.

## Privacy

The plugin only sees what the host lets it read: tasks the host hides from plugins (for example private tasks) never reach it, so they are not counted and their titles never appear. Token-like strings in titles are replaced by `[hidden]` and titles are shortened to 200 characters. Owners that are people show as "A person" (the plugin cannot read user names).

## Data

Worker data handlers: `project-overview` ({ companyId, projectId }) and `portfolio` ({ companyId }). Reads are bounded (up to 2000 tasks per project, 100 projects, 500 per page), cached 45 seconds in memory and de-duplicated while in flight. No plugin database. The pure calculations are in `src/model.ts`.

## Capabilities

| Capability | Why |
| --- | --- |
| `issues.read` | List the tasks of a project (status, priority, parent, owner, dates, blockers). |
| `projects.read` | Project name, description, status, lead, target date, goals; list projects for the rollup. |
| `agents.read` | Agent names for owners and the project lead. |
| `issue.relations.read` | Blocker of a blocked task when the task list does not carry it (at most 40 reads per refresh). |
| `ui.detailTab.register` | The project "Overview" tab. |
| `ui.page.register` | The "Projects overview" page. |
| `ui.sidebar.register` | The left-menu link and the entry under each project (this capability also covers `projectSidebarItem`). |

## Development

`npm test`, `npm run typecheck`, `npm run build` (validates `manifest.json` against the Paperclip host build when present), `npm run pack:check`.
