# POS gateway recovery

These files prevent the private Supabase gateway from remaining stopped after its
REST/auth dependencies restart. Install them on the POS host with root access:

```bash
install -D -m 0755 internext-pos-gateway-guard.sh /usr/local/libexec/internext-pos-gateway-guard
install -D -m 0644 internext-pos-gateway-guard.service /etc/systemd/system/internext-pos-gateway-guard.service
install -D -m 0644 internext-pos-gateway-guard.timer /etc/systemd/system/internext-pos-gateway-guard.timer
install -D -m 0644 container-internext-pos-gateway.service.d/dependency-restart.conf \
  /etc/systemd/system/container-internext-pos-gateway.service.d/dependency-restart.conf
systemctl daemon-reload
systemctl enable --now internext-pos-gateway-guard.timer
```

The guard waits for two failed readiness checks, only touches the gateway, and
does not restart the database, REST, or authentication services.

## Recover when the data API or web process is down

The gateway guard defers recovery while REST or authentication is inactive.
An active web unit can also be unresponsive. Check unit state and make a
bounded request to `/api/pos/health` on the local web listener before deciding
which service needs recovery.

For the case where PostgreSQL and authentication are healthy, REST has
failed, and the gateway is inactive, recover the existing release in this
order after operator approval:

1. Start `container-internext-pos-rest.service`. Check its logs for a loaded
   schema cache. If it exits again, investigate its logs before retrying.
2. Start `container-internext-pos-gateway.service`. Confirm it stays active
   and check the local web health endpoint again.
3. If the local web listener still times out, restart `internext-pos.service`.
   Check the local health response, then the public health response and
   the branch sign-in page. Confirm the expected release and selling flags.
   HTTP success from the sign-in page alone does not verify checkout.
4. Check the next guard run and recent service logs for repeated failures.

Record the observed service states and health responses. Treat deployment
of a new release as a separate operation.

Server1's 2026-12-09 journal shows systemd stopping REST before restarting
its database dependency. The database started again, while REST stayed
stopped despite its process restart policy. The REST
`dependency-restart.conf` candidate makes database restarts propagate to
REST, with REST starting after the database unit. The existing gateway
dependency then propagates the REST restart to the gateway. Test this chain
on an isolated stack before enabling the drop-in on Server1. A deliberate
database stop should leave dependent services stopped.

Install the REST and authentication drop-ins together once the isolated
container rehearsal passes. Both wait up to 45 seconds for PostgreSQL
TCP readiness. The gateway is ordered behind both units by the existing
service configuration.

A successful database restart command is only the start of verification.
Wait for authentication, REST, and the gateway to become active, then
verify that the local and public POS health responses report the expected
release and online sales state. Confirm the branch sign-in page opens and
check fresh logs. The disposable systemd rehearsal verified this ordering
with delayed readiness and confirmed all dependent processes restarted.
The bounded readiness probe also failed as expected when the simulated
database never became ready.
