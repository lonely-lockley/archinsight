# Generating Flows from Code

Flows are behavioral facts over the curated architecture. They describe which
activation drives ordered C1-C3 interactions; they do not replace `links:` and
must never rewrite the curated model automatically.

## Inventory the denominator

Start with the deterministic root inventory:

```shell
archinsight flow roots . --format json
```

The result is `flow-root-inventory.v1`. It detects supported HTTP/RPC,
scheduler, CronJob, and event-listener registrations, records exact source
evidence, and reports `traced / total` coverage. Treat the inventory as a
bounded work queue, not proof that unsupported frameworks have no roots.

Work on one untraced root at a time. Do not combine roots merely because they
share code. Use the root's exact `id` as the flow's `activation` value so the
next inventory run can measure coverage deterministically.

## Trace one root

1. Read the root registration and its target symbol.
2. Follow calls and configuration only as far as architectural C1-C3
   participants. Do not emit statement, method, or class participants.
3. Resolve DI/interface implementations and configured destinations from
   repository evidence. If a target remains uncertain, stop that branch and
   report it; never invent an import or silently omit the uncertainty.
4. Preserve sync/async behavior and source order. Use reverse arrows for reply
   or reverse traversal. Duplicate a shared fragment in the first version
   instead of inventing a reusable abstraction.
5. Compare every imported-to-imported interaction with existing `links:`.
   Missing-wire drift is a review result, not permission to add or edit a
   structural link.

Create an ordinary `.ai` source:

```insight
flow checkout
    name = Checkout
    activation = http:src/CheckoutController.java:POST:/checkout
    activationKind = http
    codeSource = src/CheckoutController.java
    codeSymbol = checkout
    codeCommit = <git-commit>

import api from context shop
import payments from context billing

api -> payments
    call = authorize
    codeSource = src/CheckoutService.java
    codeSymbol = authorize
    codeCommit = <git-commit>
```

Every generated interaction must carry `codeSource`, `codeSymbol`, and
`codeCommit` when those facts are available. These attributes are provenance;
they do not affect structural-wire matching. Keep flow ids deterministic and
human-readable from the activation identity. Authors never add step ids or
ordinals.

## Validate and review

After each generated source:

```shell
archinsight link . --format text
archinsight flow roots . --format json
```

Fix syntax and resolution errors. Surface missing-wire and ambiguous-wire
diagnostics for human review; do not suppress them or mutate `links:`. Review
the semantic diff of the generated `.ai` file, including reordered steps and
provenance changes. Re-run the inventory and report the exact coverage count,
unresolved targets, and unsupported root mechanisms.

Static tracing means “may interact”, not “always interacts”. A flow passing
through Redis or another deployment resource establishes structural exposure,
not a guaranteed outage. Retry, fallback, circuit breaker, and degradation
outcomes require explicit later semantics.
