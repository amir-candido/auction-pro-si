# Historical handoff reconciliation

The [preserved handoff](handoff-history-2026-12-03.md) contains a mixed chronology through
2026-12-03. It includes superseded next actions and point-in-time verification; it is not a current
task list. The live [handoff](../../../handoff.md) retains current authorization and standing
owner direction. This index identifies where to find the material without loading the chronology
at every session.

| Subject | Current or durable record | Historical evidence and limitations |
| --- | --- | --- |
| Product outcomes and scope | [First-release spec](../../../specs/001-first-release/spec.md) and [agent instructions](../../../AGENTS.md) | The snapshot records the restart and prior planning; it does not authorize a backend build. |
| Accepted architecture and interview decisions | [Architecture overview](../../architecture/Architecture.md) and [decision record](../../architecture/decisions.md) | The snapshot records that the owner ended the interview; the live handoff retains the instruction not to resume automatically. |
| Transaction review findings | [Bid transaction review](../../architecture/bid-transaction.md#review-findings---2026-11-30) and [closing contract](../../architecture/lot-closing.md) | The snapshot identifies the proposed review and states that the detailed protocol is unapproved. The former local issue folder was a draft; its findings are summarized in [Architecture.md](../../architecture/Architecture.md#review-and-verification-still-needed). |
| Delivery design and observed checks | [Delivery proposal](../../architecture/frontend-delivery-proposal.md) | The snapshot retains chronological setup, checks, commands and point-in-time outcomes; the proposal links to the preserved evidence. |
| Issue status and acceptance criteria | [GitHub Issues](https://github.com/amir-candido/auction-pro-si/issues) is the intended tracker | The snapshot contains status updates from different times. On 2026-12-03, repository identity and the bodies and states of issues #2–#5 were read from GitHub: #2, #3 and #5 were closed and #4 was open. The #4 criteria match the scope of its local draft task folder. These are point-in-time tracker reads, not verification of the work. |

This reconciliation preserves the original chronology as a cross-cutting record because it spans
multiple issues and decisions. It does not independently repeat historical tests or verify current
deployed state. Future issue-specific evidence belongs in its own issue or slice folder as described
in the [workflow](../../dev-workflow.md#evidence-organization).
