# Guided Conclave workflows

Choose a workflow, give it a mission, and assign a connected model to each role.
The first preset is **Draft & review**:

```mermaid
flowchart LR
  D[Drafter] --> R[Reviewer]
  D --> T[Test planner]
  R --> F[Final brief]
  T --> F
```

The drafter finishes before the two independent checks start. The final brief
receives the draft and both reviews. Every role, including the finalizer, has its
own model selector. Explicit selections are pinned; an unavailable or failed
model is reported instead of silently replaced. Auto retains the existing chat
route and fallback policy. The existing Custom team modes remain available.

Cards can move between positions with a pointer or arrow keys. Their stage
numbers and dependencies stay fixed. Small panels present the same sequence as
a vertical list. Layout and selections are session UI state: they reset on chat
changes and session clearing. They are not saved team templates in this version.

## Execution contract

- `GET /api/conclave/workflows` exposes server-owned role definitions, edges and
  models allowed by current privacy settings.
- `POST /api/conclave/run` accepts `workflowId: "draft-review"` and
  `workflowAssignments: { drafter, reviewer, "test-planner", finalizer }`, with
  provider IDs as values. Empty or missing values mean Auto.
- Client modes, personas and coordinates cannot rewrite a preset's topology.
  Both run endpoints validate the workflow before dispatch.
- The existing Conclave round engine handles checkpoints, budgets, human gates,
  cancellation and resume. No second scheduler or graph execution library is added.
- A failed draft blocks dependent reviewers. A failed review remains visible as
  incomplete evidence and produces a partial run, even if synthesis succeeds.
- Workflow identity, role model selections and finalizer selection are checkpointed
  with the existing task state and removed by the existing task/session wipe.

**These specialists are read-only.** The drafter returns a proposal or patch text;
the test planner supplies reproducible checks marked NOT RUN. Conclave does not
apply code or execute smoke tests in this preset. A completed run means the brief
was produced, not that the proposed software passed verification. Executable
verification should later use the existing sandboxed worker/adoption boundary,
with explicit artifacts and real test results passed between stages.

## Why this shape

[Anthropic's workflow guidance](https://www.anthropic.com/research/building-effective-agents)
supports simple, explicit chains and evaluator feedback where criteria are clear.
[Google Research's comparison of agent systems](https://research.google/blog/towards-a-science-of-scaling-agent-systems-when-and-why-agent-systems-work/)
finds that coordination benefits depend on task structure, with sequential tasks
sometimes harmed by extra agents. Neither establishes this preset as universally
optimal, or validates Conclave's model-role pairings.

Start with one understandable shape. Before adding automatic architecture
selection, compare it against a single-agent baseline on the same missions,
models and budgets. Measure rubric quality, unresolved defects, wall time, calls,
cost and recovery rate. Keep those measurements local and opt-in; do not market
prior model-fit scores as measured workflow quality.

## Verification

`node --test test/conclave-workflows.test.mjs` tests topology validation, explicit
models, stage ordering, pause/resume and failed dependencies with deterministic
providers. `npm run smoke:conclave-workflows` runs an isolated loopback Chromium
session through model assignment, keyboard and pointer movement, Custom team,
390px layout and a real API launch. No paid provider calls are made.

Set `CONCLAVE_SCREENSHOT_DIR` to save desktop and mobile previews from the smoke.
The repository's full test, typecheck, deep-smoke and desktop-build gates also apply.
