---
sidebar_position: 9
---

# Deployment and failure paths

**After this lesson:** you can sketch the agreed deployment direction and explain the role of workers, private storage and recovery. This is a direction for review, not proof of a deployed system.

## One client installation

The agreed direction is a provider-operated EC2 instance and separate PostgreSQL database per client, with no tenant model. The existing tenant controls remain until replacements are reviewed and verified. A proposed installation has a reverse proxy, Node HTTP API, PostgreSQL and close/email workers in containers. The proxy serves the staff and bidder builds over HTTPS; only proxy ports are public. Database storage uses a dedicated encrypted EBS volume.

```text
browser → HTTPS proxy → application → PostgreSQL on encrypted storage
                             ↘ identity, private proof storage and email services
workers → database             backups and WAL → private off-instance storage
```

The diagram is conceptual. Cognito supplies identity, private S3 stores proof, SES delivers outbox email, and a separate private S3 location is planned for backups and WAL. DNS, trusted hosts, TLS, per-client resource boundaries, credentials, monitoring and recovery need detailed review. The existing Compose file starts local PostgreSQL only; it is not this deployment. The former API Gateway/Lambda/RDS topology and existing legacy WebSocket code should not be mistaken for the current target direction.

## Follow failures

- **Close worker stops:** late bids still need rejection at decision time; overdue lots should be visibly finalizing. Operators need to see and resolve the backlog.
- **Email fails:** a committed auction decision remains committed. A worker retries durable outbox work, and failure/backlog must be visible. Provider acceptance is not proof of inbox delivery.
- **A browser loses freshness:** a displayed snapshot can become stale. The agreed direction is SSE refresh hints plus authoritative HTTP snapshots, but the protocol, bounded freshness and browser verification remain open. An open connection alone does not prove delivery.
- **Instance or volume fails:** an independently stored PostgreSQL-aware backup and an unbroken WAL archive are needed for recovery. Restore rehearsals, recovery targets and operating ownership remain open; a container restart is not a backup.

Continue with [notification delivery](./outbox-and-email.md) and [recovery](./recovery.md) for worked failure scenarios.

**Why retain RLS in a single-client installation?** Separate installations do not remove the existing authorization and data-isolation safeguards or establish complete infrastructure isolation.

Checked against `docs/Architecture.md` and `specs/001-tenant-free-transition/spec.md` in the working tree on 2026-11-17. Consult both before treating a detail as current; no deployment, recovery capability or release acceptance is established by this lesson.
