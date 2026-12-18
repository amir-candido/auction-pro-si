# Staff session refresh - local verification

The staff session regression initially failed with a session-expired error after an access-token
401. It passed after refresh and retry were implemented. A sign-out regression initially showed
that no refresh-token revocation was sent, then passed after revocation was added. A temporary
identity-service failure regression first ended the session and then passed with a retryable error.
Session tests also cover concurrent refresh and refresh-token rotation.

`node --experimental-strip-types --test apps/staff-web/tests/staff-session.test.ts` passed eight
tests. Staff and API typechecks, targeted ESLint and the staff build passed. The full staff suite
passed 20 of 21 tests before the last added session test; the existing daylight-saving test failed
with the same previously recorded result. The build reported its existing large-chunk warning.

The synthetic browser harness supports refresh and revocation. Its running instance must be
restarted to use the changes; stopping it deletes its fixture. Synthetic browser verification and
deployed Cognito app-client, session duration, logout and revocation verification are outstanding.
The app keeps tokens in memory, and reauthentication after a fully expired session does not yet
restore unsaved form edits. The API retains its five-minute access-token validation limit.
