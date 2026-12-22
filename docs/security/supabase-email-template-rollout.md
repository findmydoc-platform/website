# Historical Supabase template rollout

The former rollout used hosted Invite and Recovery templates to append a token hash to an application callback.
Those templates no longer control findmydoc delivery. Keep native Auth mail [suppressed](supabase-native-mail-suppression.md).

Website now prepares [AuthActions](auth-actions.md) and delivers links through its transactional outbox and Lettermint.
Clinic links target the [Dashboard protocol](../integrations/auth-action-protocol.md). Patient and platform links target
the Website. A callback GET validates the link without consuming the token. Confirmation requires a same-origin POST.
Use the [authentication flows](auth-flow-diagram.md) to trace completion and retries.
