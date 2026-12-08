# Proposed implementation breakdown

**Status:** The owner accepted the plan and authorized local implementation of the publication slice on 2026-12-07. No issue has been published. The subsequent catalogue and schedule slices still require refined acceptance criteria.

1. **Draft and publish an auction.** Blocked by: review of the concrete staff identity, publication authorization, RLS, audit and physical schema interfaces. Delivers the end-to-end staff and visitor journey in [the publication spec](01-publication-spec.md), including Cloudscape staff screens and an empty catalogue. Acceptance: the specified journey and access, privacy, lifecycle, audit, concurrency and UI verification pass with synthetic data.
2. **Prepare sellers, lots and catalogue.** Blocked by: the publication slice and review of applicable lot visibility and access interfaces. Delivers the separately specified catalogue journey, including seller-linked lots and public visibility when required lot and schedule conditions are satisfied. Its acceptance criteria and precise dependencies still need refinement.
3. **Configure and review auction schedules.** Blocked by: applicable catalogue capabilities and reviewed schedule and transaction interfaces. Delivers reviewed individual or shared schedules under the accepted scheduling rules. Its acceptance criteria and precise dependencies still need refinement.

The latter two entries preserve the existing draft backlog and do not authorize or finalize their scope. If a smaller catalogue/schedule slice proves independently useful, revisit its dependency edges during refinement.
