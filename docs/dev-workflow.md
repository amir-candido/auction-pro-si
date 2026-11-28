# Development workflow

AuctionPro delivers one bounded, verified slice at a time. The goal is a usable and trustworthy
auction journey, supported by short feedback loops and explicit product decisions. This workflow
adapts the local skills from `mattpocock/skills` to the project; [AGENTS.md](../AGENTS.md) owns
the execution rules, safeguards and stop conditions.

## From product decisions to delivery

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
3. **Reconcile existing work.** After drafting the new product spec, map and review every open
   item, dependency, acceptance condition and defect in the
   [transition ledger](../specs/001-tenant-free-transition/tasks.md) against the spec and/or
   GitHub issues. Preserve evidence and status. For mapped items, the issue owns live status and
   the ledger retains the link and history; continue updating the ledger for unmapped work. Make
   the ledger historical only after the mapping is complete and checked. A proposed design or test
   task does not establish a verified fix.
4. **Break down the next deliverable group.** Use [to-tickets](../.agents/skills/to-tickets/SKILL.md)
   to propose small issues with a user or operational outcome, observable acceptance criteria,
   agreed testing seams and genuine blockers. Review the breakdown with the product owner before
   publishing. Prefer independently demonstrable vertical slices; a database function or privilege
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
   limitations. Update canonical documentation for verified durable behavior or command changes;
   run `npm run docs:status-check` after documentation changes. For defects, retain a passing
   regression test and record verification evidence in the owning issue or unmapped ledger item.
   Distinguish implementation, local verification, deployed verification and release acceptance.
   Commit only on request and after verification. Use a short retrospective when a recurring delay
   or failure suggests a workflow improvement.

The comprehensive spec establishes the destination and cross-cutting decisions; it need not settle
every future workflow before an independently safe, well-defined slice proceeds. A clear, bounded
issue can serve as its own spec. Routine work does not require a separate grilling session, spec or
issue. Reuse agreed seams instead of asking for them again for each test.

## Issues and evidence

GitHub Issues in `amir-candido/auction-pro-si` is the intended tracker. Verify the repository and
access before writing; search for related work, use existing labels where practical, and use native
dependency links where available or list blockers. Publish the approved breakdown only after review.
Do not close or change existing issues merely because a spec or breakdown was drafted. Keep the
parent spec distinguishable from issues ready for implementation so automation does not attempt the
whole spec as one issue.

Track material defects as observed, proposed, implemented and verified. Record what was actually
tested and any limits; a marker check does not prove that the underlying tests ran or passed.
`npm run transition:regression-check` is a separate marker gate, not a replacement for applicable
database and API suites or role checks. A working-tree fix can be locally verified; when a commit
exists, verify it contains the tested fix before describing the committed fix as verified.

## Safeguards and release

Follow [AGENTS.md](../AGENTS.md), the [architecture overview](Architecture.md), and the relevant
bid, closing, database and auction-rule contracts for every slice. Preserve existing tenant and
authorization controls until reviewed replacements are implemented and tested. Stop when a
critical safeguard cannot be preserved or verified, a scope or approved architecture decision must
change, or another project stop condition applies. Resolve conflicts in the specifications rather
than silently choosing an interpretation.

Use only synthetic data for local work. Deployed AWS verification is user-operated by default;
follow the identity, permission and command restrictions in AGENTS.md. Local completion does not
imply deployment or release acceptance. The first-release financial workflows remain to be specified
after the tenant-free transition; plan staggered scheduling early enough to inform closing design.
