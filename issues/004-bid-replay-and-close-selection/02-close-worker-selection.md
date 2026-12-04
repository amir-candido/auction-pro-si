# 02: Closing-worker selection

## Outcome

Prepare a reviewable, narrowly privileged selection and retry contract that allows due auctions to
make progress under contention and rechecks lot state under the auction lock.

## Read

- [Bid transaction review findings and shared close](../../docs/architecture/bid-transaction.md)
- [Lot closing contract](../../docs/architecture/lot-closing.md)
- [GitHub issue #4](https://github.com/amir-candido/auction-pro-si/issues/4) for acceptance criteria.

## Output

Describe selection, bounded waits, retry, worker overlap and restart, fresh deadline checks,
privileges, visibility and concurrency test seams. Identify workload and progress targets that need
operator agreement. Treat the contract as proposed until reviewed; do not implement the worker.
