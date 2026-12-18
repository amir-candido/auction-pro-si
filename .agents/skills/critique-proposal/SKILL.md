---
name: critique-proposal
description: Write or revise a self-contained technical design proposal for independent engineering critique. Use when the user wants a concrete proposal to share with a reviewer, not for routine implementation or an ordinary code review.
---

# Engineering proposal for critique

Produce a decision-ready document that an expert unfamiliar with the project can understand and challenge. Follow the user's requested destination and repository workflow; a proposal does not authorize implementation, publication, tracker changes, or acceptance.

## Prepare

Read the current task, applicable product and architecture contracts, relevant code and existing decisions. Distinguish facts, accepted constraints, assumptions, candidate choices and actual evidence. Verify consequential external technical claims against current authoritative documentation when needed. Preserve unresolved conflicts and stop conditions; do not invent product decisions, workload figures, verification results or approval.

## Write

Recommend a concrete, proportionate solution to the stated problem. Give enough context for a first-time reader: product and actors, current state, objectives, constraints, and why the problem matters. Explain the proposed behavior and the mechanisms needed to make its important guarantees credible, including relevant boundaries, failure and recovery paths, and residual risks. Compare realistic alternatives, their costs and why the recommendation fits. Relate each material control or complexity to a plausible risk; avoid mechanisms and edge cases unsupported by requirements or evidence. State what has and has not been implemented or verified.

Scale detail to the decision. For authorization, durable state, or concurrent operations, identify who can do what, transaction and trust boundaries, ordering or atomicity where essential, and meaningful failure scenarios. For performance-sensitive proposals, state the workload assumptions or missing inputs and how to measure the impact. Identify open decisions and genuine blockers with responsible roles and when they matter, without presenting invented dates or tentative defaults as accepted decisions. Include focused verification scenarios and questions that would help an expert challenge the recommendation. Link the authoritative sources and evidence needed to review claims.

Write a coherent document rather than a checklist-shaped specification or a generic template. Prefer the smallest design that preserves the actual requirements. Make it usable as a standalone artifact while linking detailed source contracts where appropriate.

## Incorporate critique

Evaluate each material finding against the source contracts and evidence. Accept corrections that improve the design; explain material disagreements or unresolved trade-offs. Preserve user decisions and do not imply a reviewer approved a new revision. When feedback changes the design substantially, rewrite affected sections into one coherent current proposal and remove contradictory superseded instructions; retain history only when it has a concrete purpose. Recheck status, open decisions, scope and verification scenarios. Seek user judgment where product scope, accepted architecture or other applicable stop conditions require it.

Deliver the document and identify the next review or decision, its status and any meaningful limitations. Update the local task router or handoff when the repository requires it; leave external tracker writes to the applicable authorization and workflow.
