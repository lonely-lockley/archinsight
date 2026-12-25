# Tracing Flows from Code

Use this reference for evidence collection and tracing. For as-is documentation
or governance, see [Architecture from Implementation Evidence](architecture-from-code.md).
For a flow-only change, preserve the existing model and its `links:`.

## Inventory the evidence and entry points

Identify the Insight project root independently of the implementation roots.
Point model commands at the intended Insight project. A larger repository
root may contain unrelated models and example fixtures. Inventory accessible
repositories and revisions, code, effective configuration and IaC, and available
models, diagrams and documentation. Record gaps in access and scope.

Use code and effective configuration as primary evidence of implementation.
Existing diagrams and documents can clarify names, boundaries and intent.
In governance, the selected model supplies the expected architecture.
Record conflicts and unresolved targets explicitly.

Start at real UI actions, API/RPC handlers, scheduled jobs, incoming events,
or transitions from another flow. Inspect the framework's actual registration
mechanisms and UI handlers. When the working directory is the Insight project
root and contains relevant implementation sources, use the inventory as an
additional input:

```shell
archinsight flow roots . --format json
```

`flow-root-inventory.v1` counts only the supported registrations found under
that directory and their linked flows. For example, an HTTP route detector may
miss a handler declared through a framework's file naming convention.
Treat `0/0` as no roots detected by this scan. Track relevant roots located
manually, traced scenarios, unchecked variants and unresolved segments in the
project notes or report. If the project uses the CLI inventory's activation
mapping, keep the exact detected root id in `activation`. Keep source, symbol
and revision provenance on interactions.

## Trace one scenario at a time

1. Follow the actual path from trigger to an observable result. Verify relevant
   success, failure and partial-success paths. Follow meaningful continuations
   after the core operation, such as a save that persists data before a later
   refresh fails. Keep asynchronous result delivery separate from synchronous
   responses.
2. Resolve interface implementations, dispatch, feature flags, targets and
   environment-specific behavior from source and configuration evidence.
   For remote interactions, resolve the transport and operation separately.
   Record uncertainty at the point where a path becomes unverified. Keep
   evidence and flow participants at architectural C1–C3 granularity. Use files
   and symbols as provenance instead of modeling their names as participants.
3. Use [Authoring Flows](flow-authoring.md) for the actual source. Keep a stable
   human-readable flow id and preserve source order and data direction.
   [Connect cross-service subprocesses](#connect-cross-service-subprocesses).
   Carry `codeSource`, `codeSymbol` and `codeCommit` on the implementation interaction when
   available. Record the verified remote transport in `technology` so it
   appears next to the operation in the diagram. Leave it unset for ordinary
   local function calls. Record shared verification scope and revisions separately.
   Authors never add step ids or ordinals.
4. Link the selected Insight project and inspect diagnostics. Review the
   semantic changes in participants, branch structure, interactions and
   provenance. Report traced coverage and evidence gaps. Treat static evidence
   of a configured path as possible behavior within that scope. A flow's use of
   a resource establishes structural exposure and does not predict an outage.

## Connect cross-service subprocesses

At each outbound HTTP or RPC call, message publication, or callback, look for
the receiving entry point in the in-scope repositories. Match a route and
method, an RPC service and operation, or an event contract and subscription.
Check the effective destination and branch conditions in code and configuration.
A shared service, broker, or topic can lead to several different handlers.
Record unclear targets as gaps and continue only along evidenced paths.

When the receiving entry point starts a separately modeled subprocess, include
the boundary interaction in the calling flow. Record who calls whom,
`technology`, `codeSymbol`, and the purpose in `description`. Place
`ref <subprocess-id>` where the handoff occurs. A reference can mark the entry
or exit of a flow or appear inside any branch, including a nested branch.
Reuse an existing flow for the same entry point when its scope matches.
When creating a subprocess in scope, give it a name that tells the reader
what it accomplishes. Keep the root flow readable as the overview, with
the ordered calls and `ref` frames showing when and why work moves across services.

The linker requires reciprocal references between flows in the same Insight
project. For a one-way handoff, use the receiving flow's entry reference to
identify the originating flow. For a synchronous return or later continuation,
place the reference where that transition occurs. Draw a reply arrow only when
the implementation sends one. Link the project and inspect both sequences to
verify the order and branch placement.
