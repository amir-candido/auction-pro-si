# First-release proposal reconciliation

On 2026-12-03, `gh repo view --json nameWithOwner,url` confirmed
`amir-candido/auction-pro-si`. `gh issue list --state all --limit 200 --json
number,title,state,labels,url` and `gh issue view` for #2 through #5 returned the following
point-in-time tracker information. The tracker has no open issues in that result. This is a
planning reconciliation, not independent verification of the reported implementation or checks.

| Existing issue | Relationship to the local proposals | Remaining distinction |
| --- | --- | --- |
| [#2](https://github.com/amir-candido/auction-pro-si/issues/2), closed | Preview CI supports delivery work; it is not a new proposal. | Its recorded checks cover disconnected previews only. |
| [#3](https://github.com/amir-candido/auction-pro-si/issues/3), closed | Substantial overlap with [proposal 1](../../../issues/drafts/review-delivery-and-environment-design/README.md). Reuse its delivery review and identify specific remaining decisions before proposing further review. | Closure does not settle every future delivery, application secret or recovery decision. |
| [#4](https://github.com/amir-candido/auction-pro-si/issues/4), closed | Inputs to [proposal 8](../../../issues/drafts/design-staggered-schedules-and-closing-groups/README.md) and [proposal 12](../../../issues/drafts/review-bid-close-and-revocation-transaction-protocol/README.md); it is not the complete schema and lock-graph review. | Its GitHub acceptance checkboxes remain unchecked despite closure. The local combined review records proposals and outstanding questions; no implementation or capacity verification follows from closure. |
| [#5](https://github.com/amir-candido/auction-pro-si/issues/5), closed | Substantial overlap with [proposal 2](../../../issues/drafts/deliver-a-versioned-frontend-tracer/README.md). Reuse the recorded operator-led tracer evidence and scope any remaining work separately if the owner reopens that area. | Its body retains unchecked checkboxes and reports an initial synthetic deployment. The later [delivery record](../../architecture/frontend-delivery-proposal.md#bidder-preview-tracer-status---2026-12-03) also records same-artifact repeat publication. Scoped permissions, automated delivery, recovery and teardown remain unverified or deferred. The owner chose to move on from preview work; do not restart it without their direction. |

The remaining proposals 3–7, 9–11 and 13–25 have no matching issue among #2–#5 by title
and body. This comparison does not establish that their acceptance criteria, ordering or blockers
are ready for publication. Proposal numbers are local identifiers, not GitHub issue numbers.

## Refinement before publication

- Keep preview-specific remaining work deferred under the owner's instruction; if revisited, scope
  narrowly from the linked review and evidence rather than duplicating closed issues.
- Use the #4 review as input to schedule and transaction design. The proposed dependency from
  12 to 8 requires review: schedule design must inform the lock graph, but the two reviews may
  need to iterate. Do not infer that either design is approved or that all of 8 must finish first.
- Review acceptance criteria and genuine dependencies for all remaining proposals against the
  spec and relevant contracts. In particular, review whether 13–16 can be sequenced without
  temporarily violating soft-close and closing guarantees; a proposal dependency alone does not
  authorize an unsafe intermediate state.
- Split broad design-plus-implementation proposals, including settlement (22) and correction
  (23), and operational work (24–25), where needed into reviewable slices. Financial, freshness,
  action/field access, recovery and exceptional-intervention decisions remain open in the spec.
- The spec's testing seams are proposed for owner review. Record agreed seams and observable
  acceptance criteria during refinement; do not represent the existing proposal summaries as
  implementation-ready issues.

No GitHub writes were made. The owner selected these proposals for local drafting; the required
review of a refined breakdown before publishing remains outstanding. Backend implementation and
deployed AWS operations retain the restrictions in the [handoff](../../../handoff.md) and
[AGENTS.md](../../../AGENTS.md).
