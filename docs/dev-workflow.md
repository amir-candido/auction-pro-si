# Development workflow

AuctionPro delivers one bounded, verified slice at a time. The goal is a usable and trustworthy
auction journey, supported by short feedback loops and explicit product decisions. This workflow
adapts the local skills from `mattpocock/skills` to the project; [AGENTS.md](../AGENTS.md) owns
the execution rules, safeguards and stop conditions.

## Workflow improvement plan

This ordered plan adapts the short live status, task routing and just-in-time reading practices from
`auction-pro-mt` to this repository. It is a plan for subsequent work; it does not change the current
execution rules, authorize product implementation or establish that the steps are complete.

1. **Inventory the handoff.** Review `handoff.md` for current direction, owner instructions,
   unresolved decisions and verification evidence. Identify the authoritative destination for each
   material item and any conflicts or information found only in the handoff. Preserve existing
   owner decisions and distinguish historical evidence from current status.
2. **Reconcile durable records.** Put unique material decisions and contracts in the relevant
   spec or architecture document, and task status, blockers and verification evidence in the
   relevant issue or existing evidence document. Link to existing records instead of duplicating
   them. Verify GitHub repository and access before tracker writes; if unavailable, record the
   limitation and retain the material locally for later reconciliation.
3. **Shorten the handoff.** Replace the chronology with the current objective and authorization,
   current state, active task or owner decision, immediate next action, task-specific constraints
   and links to authoritative records. Preserve standing owner instructions. Keep it a navigation
   aid, not a changelog; aim for about 30–50 lines when practical, without omitting critical context.
4. **Define the routing rules.** Update `AGENTS.md` and this workflow as needed: start with the
   agent rules, short handoff and active issue or other explicitly selected task; read relevant
   supporting specifications, code and contracts just in time. Search large documents and read
   the applicable sections, expanding the context whenever dependencies or safeguards require it.
   Use story folders and focused task files as described below; a clear, self-contained task
   need not have a separate folder. Replace handoff status when it changes rather than appending a work history.
5. **Try the workflow on one bounded task.** Use the selected issue to check whether its outcome,
   acceptance criteria, blockers and supporting references are sufficient. Record results and
   limitations in the owning issue or appropriate evidence document, update durable contracts as
   needed, and leave a concise next-action handoff. Respect the current authorization and stop
   conditions throughout.
6. **Review and adjust.** Check whether the next session can find the task and its necessary context
   without reading historical logs, and whether any important information was missed. Consider a
   lightweight link or handoff-structure check only if it solves an observed problem. Such a check
   cannot prove that status is accurate or that verification passed. Capture reusable solutions
   selectively in existing records; introduce a separate store only if a real need emerges.

The single-client architecture, product scope, existing safeguards and user-operated deployed AWS
verification remain governed by the current project instructions. The other repository is a workflow
reference, not an authority for this project's architecture or permissions.

## Evidence organization

For each future issue, create `docs/evidence/<issue-number>-<short-name>/` for its evidence as
part of the issue work. For a slice spanning related issues, a descriptive slice folder may also
hold shared evidence; link it from the affected issues. Link evidence from its owning task and
tracker issue when available. Use `docs/evidence/cross-cutting/` for records that span unrelated
work and cannot be accurately assigned to one issue. Record the context, date, commands and results, limitations and verification state as
applicable; preserve original evidence and avoid copying it into the live handoff. Historical
records do not supersede current decisions or constitute current authorization.

## Story folders and review evidence

Organize implementation work around stable first-release story IDs in
[the story index](../issues/README.md). Each `issues/story-<ID>-<short-name>/` folder has a
README linking the story outcome, implementation context, relevant accepted reviews and contracts,
GitHub issues, blockers, tasks and verification evidence. Numbered task files describe focused
work and required reads; they are not GitHub issue numbers. A story can span several issues and
an issue can advance several stories. Use short outcome-oriented titles for implementation issues;
design, defect and operational issues describe their own outcomes.

A story ID is separate from a GitHub issue number. GitHub Issues remains the tracker for published
issue status and dependencies; reconcile both sides when access permits. Story folders and task
files do not authorize implementation. Apply the review rule below to proposed breakdowns; never infer
issue completion from an accepted design. Keep shared implementation context linked where it serves
more than one story under [`issues/shared/`](../issues/shared/README.md). Place story-specific
implementation context in its story folder; a self-contained task need not have its own folder.

Place review task routers, proposals and historical evidence under the relevant `docs/evidence/`
folder. Canonical accepted requirements and decisions remain in the spec and architecture. Link
all applicable reviewed inputs directly from each story; preserve provenance and distinguish
accepted decisions from proposals and open work. Read the applicable contracts before implementation.

Move a story folder to `issues/done/` only when its complete accepted outcome and verification
criteria are met. A completed slice, review or locally verified implementation does not by itself
complete a broader story or establish deployed acceptance. Update links and the handoff after moves;
record an explicit mapping where historical paths or identifiers matter.

## Planning and feedback rhythm

Begin with the common, practical path through the selected outcome. Include exceptional cases when they are necessary for safety or correctness, required by an accepted contract, or grounded in a real user need or evidence. Leave other exceptions out of the current scope and revisit them when a concrete need arises. This does not weaken the safeguards or stop conditions in [AGENTS.md](../AGENTS.md).

For a selected design, consult a small number of relevant sources on the common approach before deciding how to implement the slice. Prefer official documentation and tutorials, including AWS guidance where applicable; verify consequential technical claims against authoritative sources. Summarize the patterns and decisions that help the selected outcome. External examples inform the design but do not add product requirements, and research should not expand into unsupported exceptions. Scale the effort to the task.

Use a Scrum-inspired sprint rhythm with continuous integration, delivery practices and TDD. Start
with two-week sprints as an experiment and adjust the cadence to actual availability and experience.
Each sprint has one goal, a small forecast of work and a reviewable increment. A sprint is a
feedback cycle; it does not require a production release.

Maintain one ordered product backlog in the intended GitHub Issues tracker. Include product
capabilities, defects, risk reduction and necessary engineering work. Connect each item to a user
outcome or a concrete safeguard. Order work by value, risk, dependencies and what needs to be learned;
revise the order as evidence changes. Use the first-release spec and architecture as the accepted
product and technical boundaries.

Use GitHub labels `type:design` for design or discovery, `type:implementation` for implementation
work, and the existing `bug` label for defects. A design review records its supported feature and
links to the implementation issue or identifies its unpublished draft or missing follow-up. The
[review-to-implementation map](../issues/review-implementation-map.md) provides local navigation;
GitHub remains authoritative for published issues. Refine only the decisions needed for a selected
slice; a design issue closing does not establish that a capability is implemented or verified.

Refine upcoming work throughout the sprint. Investigate uncertainty and apply the feature
discovery, spec and ticket workflow below where needed. A ready issue has an observable outcome,
acceptance criteria, applicable decisions and safeguards, agreed testing seams and genuine blockers.
It is small enough to complete and review within the sprint. A clear, bounded issue can serve as its
own spec; routine work does not require a separate grilling session, spec or issue.

At sprint planning, review the highest-priority ready work and available capacity, agree on one
sprint goal, and select a realistic set of unblocked issues. Allow for testing, review,
documentation, discovery and unexpected work. Identify what can be demonstrated and what evidence
will be needed. The selection is a forecast: adapt it when evidence changes without weakening
acceptance criteria or safeguards. An illustrative future goal is to demonstrate that an
authenticated bidder can access only their own registration in a synthetic local environment;
its prerequisites and suitability must be assessed before selection.

Keep work in progress low and implement one bounded issue at a time. A board may use Backlog,
Ready, In progress, Review / verification and Done, with blocked work clearly marked and its
blocker and next action recorded. A brief, optionally asynchronous daily check-in covers progress
toward the goal, the next step and blockers. Story points and burndown charts are optional planning
tools, not measures of individual or agent productivity.

At the **sprint review**, demonstrate or otherwise inspect the completed increment against the
goal and acceptance criteria, discuss remaining work and feedback, and reorder the backlog as
needed. Involve representative users where possible. At the **retrospective**, inspect how the work
was done, identify delays or quality problems and select a concrete improvement and next action for
the following sprint. Keep product feedback and process improvement distinct.

## From product decisions to delivery

For a selected task with an agreed outcome, choose routine implementation details and sequence work
autonomously within accepted scope, architecture, contracts and safeguards. Request owner review when
a decision changes accepted product outcomes or architecture, introduces excluded scope, conflicts
with an accepted decision, or meets a stop condition. Present the decision and its consequences.
Review an issue breakdown before publishing when it introduces new product scope or unresolved product
decisions. A breakdown that only organizes already approved work may be prepared and published without
another review, subject to tracker rules and existing authorization; it does not itself authorize
implementation.

When a design needs independent engineering critique, use [critique-proposal](../.agents/skills/critique-proposal/SKILL.md) to prepare a self-contained, proportionate proposal and reconcile feedback. This supports review of the selected work; it does not make an expert critique or a separate proposal mandatory for routine issues, approve product decisions, or authorize implementation.

1. **Prepare and grill.** Read the product vision, relevant architecture, existing code, open
   work and evidence. For a feature or unresolved product decisions, use
   [grill-me](../.agents/skills/grill-me/SKILL.md) and
   [grilling](../.agents/skills/grilling/SKILL.md) to work through decisions in rounds. Find
   facts in the available sources; ask the product owner for decisions requiring their judgment.
   Capture agreed terms and decisions. If conversation cannot settle a question, use a bounded
   investigation or prototype and return with evidence.
2. **Write the product spec.** Use [to-spec](../.agents/skills/to-spec/SKILL.md) to synthesize
   the agreed decisions into a versioned spec. Cover first-release outcomes, actors and journeys,
   rules, constraints, exclusions, open decisions and acceptance outcomes. Agree on testing seams
   and record them in the spec or issue. Link detailed architecture contracts rather than
   duplicating them. Distinguish decisions and proposals from implemented and verified behavior.
   Review the draft with the product owner before using it as the basis for delivery. Do not invent
   answers for unresolved decisions.
3. **Reconcile existing work.** Map open requirements, dependencies, acceptance conditions and
   defects against the product spec and relevant issues. Record evidence and status in the
   relevant issue. A proposed design
   or test task does not establish a verified fix.
4. **Break down the next deliverable group.** Use [to-tickets](../.agents/skills/to-tickets/SKILL.md)
   to propose small issues with a user or operational outcome, observable acceptance criteria,
   agreed testing seams and genuine blockers. Apply the review rule above before publishing.
   Prefer independently demonstrable vertical slices; a database function or privilege
   boundary can also be an independently verifiable slice. For a mechanical change that cannot
   safely stay green in vertical slices, consider an expand, migrate and contract sequence without
   retiring existing protections prematurely.
5. **Implement one issue.** Read its acceptance criteria, relevant contracts and code. Use
   [TDD](../.agents/skills/tdd/SKILL.md): write one meaningful behavioral test at an agreed seam,
   run it and record the observed failure, implement the minimum to pass, then refactor while green
   before the next test. An existing failing test can supply the red step if it exercises the
   defect. Use real disposable PostgreSQL and concurrent transactions when required to verify
   database, RLS, locking or transaction guarantees. Use appropriate checks rather than artificial
   tests for investigation and documentation.
6. **Review and record.** Check the change against the issue, applicable contracts and safeguards;
   run appropriate tests, role checks, lint and type checks. Record commands, results and
   limitations. Update canonical documentation for verified durable behavior or command changes.
   For defects, retain a passing
   regression test and record verification evidence in the owning issue.
   Distinguish implementation, local verification, deployed verification and release acceptance.
   Commit only on request and after verification.

The comprehensive spec establishes the destination and cross-cutting decisions; it need not settle
every future workflow before an independently safe, well-defined slice proceeds. A clear, bounded
issue can serve as its own spec. Routine work does not require a separate grilling session, spec or
issue. Reuse agreed seams instead of asking for them again for each test.

## Issues and evidence

GitHub Issues in `amir-candido/auction-pro-si` is the intended tracker. Verify the repository and
access before writing; search for related work, use existing labels where practical, and use native
dependency links where available or list blockers. Apply the review rule above before publishing a breakdown.
Do not close or change existing issues merely because a spec or breakdown was drafted. Keep the
parent spec distinguishable from issues ready for implementation so automation does not attempt the
whole spec as one issue.

Track material defects as observed, proposed, implemented and verified. Record what was actually
tested and any limits; a marker check does not prove that the underlying tests ran or passed.
A working-tree fix can be locally verified; when a commit
exists, verify it contains the tested fix before describing the committed fix as verified.

## Preview checks

Use Node.js 24 and npm from the repository root. Install the locked dependencies with `npm ci`,
then run the same checks as the preview CI workflow:

```sh
npm run build:bidder-web
npm run test:bidder-web
npm run test:staff-web
npm run typecheck:staff-web
npm run build:staff-web
```

The bidder build includes its TypeScript check. The bidder test covers the sample catalogue; the
staff tests cover the local session, publication client and selected workflow behavior. Neither preview has a configured lint command. The
GitHub Actions workflow runs these checks for pull requests and pushes to `main`; it does not deploy
the previews or verify auction functionality. A hosted run is needed to verify CI itself.

## Definition of done and delivery states

For an implementation issue, done means its acceptance criteria are met within approved scope;
meaningful behavior has appropriate passing tests; applicable lint, type, build, integration and
security checks have run with results and limitations recorded; and the change has been reviewed
against the relevant contracts and safeguards. Update canonical documentation for verified durable
changes, record material deferred work and defects, and make the result demonstrable or otherwise
independently verifiable. Applicable checks depend on the change; a marker does not establish that
tests passed.

Report the state supported by evidence:

| State | Evidence |
| --- | --- |
| Implemented | The change exists. |
| Locally verified | The stated checks passed against the working tree or identified commit. |
| Integrated | The reviewed change entered the agreed shared branch and applicable CI passed. |
| Deployed and verified | The identified version was deployed and checked in the stated environment. |
| Release accepted | The responsible person accepted the release for its intended use. |

These states are distinct. Local completion does not imply deployment or release acceptance, and a
deployment smoke test alone does not establish auction correctness or concurrency safety. Design CI/CD
to support frequent integration, appropriate automated checks and controlled deployment. Production
deployment and release acceptance remain separate decisions; do not assume a merge automatically
authorizes production deployment. The pipeline and infrastructure remain to be designed and reviewed.

## Safeguards and release

Follow [AGENTS.md](../AGENTS.md), the [architecture overview](Architecture.md), and the relevant
bid, closing, database and auction-rule contracts for every slice. Implement and verify authorization controls appropriate to each protected operation. Stop when a
critical safeguard cannot be preserved or verified, a scope or approved architecture decision must
change, or another project stop condition applies. Resolve conflicts in the specifications rather
than silently choosing an interpretation.

Use only synthetic data during development and verification. Initial deployments target AWS EC2 through CI/CD. Deployed AWS verification is user-operated by default;
follow the identity, permission and command restrictions in AGENTS.md. Local completion does not
imply deployment or release acceptance. The first-release financial workflows remain to be specified; plan closing schedules early
enough to inform closing design.
