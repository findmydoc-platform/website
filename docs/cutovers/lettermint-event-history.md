# Lettermint event history

[Website #2558](https://github.com/findmydoc-platform/website/issues/2558) removes the legacy event fields.
The release starting with v0.59.1 writes replay receipts but still reads the old columns. The contract application
reads and writes the event table on either schema. Hosted builds defer
`20261210_083429_remove_legacy_lettermint_event_fields`. Preview builds check for legacy provider events before their
app can be deployed. For Production, release owners run the data check on a restore or read replica before deploy.
A failed build or a Preview deployment on a qualified URL leaves the active application on the expanded schema.

## Switch and verification

Website release owners apply these steps independently in Preview and Production.

1. Rehearse the migration on a disposable restore. Confirm backup and point-in-time recovery. Record the scoped
   outbox, internal event and replay receipt counts, and confirm there are no legacy provider events.
2. Deploy the contract application on the expanded schema. Verify the served revision at the shared domain and the
   deployment used by the scheduled worker. Route the Lettermint callback and transactional email callers to the
   contract application. Retire access to older deployments that can reach the same database.
3. Verify signed callback handling and a replay, and check that the worker can read the queue. From the verified
   release checkout with the matching operations database connection, run
   `bash .codex/scripts/payload-migration.sh migrate`. The migration stops on a legacy row or if the exclusive
   lock cannot be acquired within two seconds. Investigate either condition before retrying.
4. Verify the migration ledger and the removed columns. Compare the scoped counts and repeat the callback, replay
   and worker checks. Record the evidence in the shared platform release. Normal 28-day retention stays in effect.

## Rollback

Before the migration, the old application can use the expanded schema. After the migration, restore the three
nullable columns and seven enum values with the down migration before routing traffic to the old application.
Verify that this is the latest applied migration before using the down command. If later migrations are already
applied, assess those dependencies and roll forward or recover from a compatible database backup.
