# Deferred edge cases

This is a lightweight list of scenarios deferred to keep current work moving. Inclusion is not a release decision or a commitment to implement a fix. Reconsider an item if evidence changes its likelihood or impact, or when related work makes it inexpensive to address. Keep auction correctness, security, isolation and other release-critical requirements in the active feature and applicable specifications.

| Scenario | Why deferred | Revisit when |
| --- | --- | --- |
| A staff member refreshes the lot list during a pending create, reopens the form and submits again before the first request finishes. Refresh unmounts the form and its submission guard. | This sequence is considered unlikely. Its practical impact and server safeguards have not been verified for every variation; it is not a current task. | Related creation or navigation work, observed occurrences, or evidence of consequential duplicate records. |
