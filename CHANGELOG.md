# Changelog

## 0.3.4

- A CEO comment on the parent up to 15 minutes before the ping also counts as the answer, and the wake message asks the CEO for one comment (done, or waiting on purpose and for what). On 1 Jan a card reached the Board for S6 and S7, which were waiting on purpose, because the CEO had explained that a minute before the ping.

## 0.3.3

- A comment by the CEO (the woken agent) on the parent task after the ping counts as handled, so no Board card is raised; the CEO opens a card itself if it cannot decide. The Board card comes only when nobody answered in time.

## 0.3.2

- The CEO is found by role `ceo`, else by the name or title "CEO" (ALR agents all have the role `general`, so no CEO was found and nobody was woken). With nobody to wake, the watch state says so.

## 0.3.1

- The last failed CEO wake is kept in the watch state (time, agent and error), so a wake that Paperclip refuses can be diagnosed.

## 0.3.0

- **Stall watch.** Name parent tasks in the plugin settings. Every 10 minutes, without any AI, the plugin looks at their open sub-tasks for: no movement for 30 minutes, blocked although every blocker is finished, or a failed last run with no newer one. A new stall gets one comment on the parent task and wakes the CEO. If it is still there 60 minutes later, a card for the Board is added to the parent task.
- **Watch tab** on the project overview with each watched task's signal, how long, owner and when the CEO was pinged.
- The plugin is no longer read only. New capabilities: `issue.subtree.read`, `issue.comments.read`, `issue.comments.create`, `issue.interactions.create`, `issues.orchestration.read`, `agents.invoke`, `jobs.schedule`, `plugin.state.read`, `plugin.state.write`.
- Not checked yet: pull request verdicts.
- Comments on a task by the agents the watch wakes (the CEO by default) are follow-ups, not progress, so a nudge alone does not clear a stall.
- A stall that clears and comes back within 2 hours keeps its mark: no second comment, and the Board clock keeps running from the first CEO ping.

## 0.2.0

- **Fresher numbers.** The pages refresh every 15 seconds instead of every minute, and the server keeps an answer for 10 seconds instead of 45. The Refresh button now reads the project again right away instead of showing the cached answer.
- **Tabs on the project overview:** Features, Risks, Delivery trend and Recently delivered, each with its count. The project header and KPI tiles stay above the tabs.

## 0.1.0

- First release: project "Overview" tab, "Overview" link under each project in the left menu, and a "Projects overview" page with a rollup of every project.
- Read only. Capabilities: `issues.read`, `projects.read`, `agents.read`, `issue.relations.read`, `ui.detailTab.register`, `ui.page.register`, `ui.sidebar.register`.
