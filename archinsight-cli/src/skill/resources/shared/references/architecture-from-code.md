# Architecture from Implementation Evidence

Use this workflow for documenting current behavior or reviewing implementation
against an agreed architecture. Read [Tracing Flows from Code](flows.md) for
evidence collection and [Authoring Flows](flow-authoring.md) for Insight syntax.

## Choose the mode

- **As-is documentation** builds or refreshes the model from implementation
  evidence. The deliverables are the updated model, flows, and scoped
  verification checkpoint.
- **Governance** maintains the agreed logical and physical model as the
  specification. Compare observed behavior with it and deliver a drift report
  for the user to resolve.

Use the request and existing project notes to choose. If unclear, ask whether
the model should describe how the system currently works or govern how it is
expected to work. Record the choice and scope in the project's working notes
outside the generated skill. Honor later changes. A team can switch to
governance after bootstrapping from code, authoring a model, or
[importing one](importing-models.md).

## Verify incrementally by scope

Keep a checkpoint for each verified scope. Record the scenario or entry point,
the covered branches, runtime variants or environments where relevant, the
implementation revision for each repository involved, and the verification
date. A step's `codeCommit` cites its source evidence. It does not record
verification coverage.

On the next pass, compare the last verified revision of each requested scope
with its target revision. Use the diff to find affected scenarios, including
shared code, configuration, changed entry points, and deleted or renamed files.
Retrace the affected paths through their results, reading unchanged parts
where necessary to understand the behavior.

In governance, record the specification revision too. Revisit affected
expectations when that revision changes, even if the implementation diff is
empty. A checkpoint records the scope examined. Carry unresolved findings
forward across passes until evidence or a user decision resolves them. Keep
any recorded last-conforming revision separate from the coverage checkpoint.

Advance only the scope verified at the new revision. If A was verified at
`r1` and only B was checked at `r2`, the next pass for A still starts at
`r1`, even in the same repository. A partial pass can record a narrower
checkpoint. Preserve the earlier baseline for everything outside it.
Advance a shared checkpoint only after verifying its entire scope.

Check that each Git baseline exists and is an ancestor of the target before
using it for an incremental pass. After a squash, rebase or history loss, use
a demonstrably equivalent verified snapshot or retrace the relevant scope.
Record any limits. With user consent, store the revision and date as custom
model attributes when the associated scope can be expressed unambiguously.
Otherwise keep the scoped checkpoint in the project notes.

## Document or bootstrap an as-is model

Before creating a model, establish which of C1, C2 and C3 the user wants.
For C4 Code, explain that the detail changes quickly and that large models
can cost more to process and maintain. Simon Brown recommends on-demand code
diagrams or limiting durable detail to important or complex components.
Confirm the user's choice and scope before creating C4. Flows still describe
architectural C1–C3 interactions.
[C4 guidance](https://c4model.com/diagrams/code)

Use the following sequence to bootstrap a project without a model.

1. Trace each in-scope scenario from its trigger to its result and write a
   draft `.ai` flow. Import any participants already modeled and declare other
   C1-C3 participants within the flow. Preserve interactions, branches, and
   provenance.
2. Reconcile participant identities across all drafts. Use responsibilities,
   ownership, runtime boundaries, and source evidence to consolidate repeated
   participants. Resolve uncertain mappings before marking the flow complete.
3. Declare the canonical participants at the agreed logical levels. Write
   explicit `links:` for evidenced dependencies at the most specific meaningful
   level and let the view lift them where appropriate. Preserve distinct
   dependencies and all repeated flow occurrences. A synchronous reply uses
   the original call's wire. Keep the actual data direction for each
   interaction, including [consumer-owned async wires](flow-authoring.md#write-interactions-in-their-real-direction).
4. Replace local declarations with imports of canonical elements. For a
   deployment resource, use `bind` when the imported owner already has the
   corresponding effective deployment use. Check that steps, order, directions,
   branches, references and provenance survive. Keep unresolved drafts visible
   as incomplete and record what evidence is missing.

Run `archinsight link <model-root> --format json` after the rewrite. Matching
is skipped for draft interactions with local endpoints. Inspect diagnostics
explicitly because a warning can accompany a successful exit. Query each
requested C view at the corresponding source or context and inspect its
semantic graph. This command inspects a C3 view.

```shell
archinsight query <model-root> --source <logical-source.ai> --view c3 --format json
```

In the verified scope, a completed bootstrap has zero flow-local participant
declarations, zero linker errors and zero `FLOW_WIRE_MISSING` warnings for
the final flows. Every evidenced sibling relationship appears in its C view and
every sibling arrow in that scope has a supporting scenario interaction. Check
both directions using endpoint, direction, relationship type and provenance.
Account for normal roll-up and the selected view's scope. A query edge marked
`observedOnly` is a flow overlay. It cannot satisfy a declared relationship
check even if it is visible in the selected C view.

For later as-is passes, update the affected model and flows from newly
verified evidence and repeat these checks for the updated scope. Resolve
discrepancies as documentation work and report unresolved evidence as coverage
gaps.

## Review governed architecture

Identify the agreed logical and physical model revision and the change under
review. Trace the relevant code at the target revision. Link observed flows
against the governed model without changing its declarations or `links:`.
For review-only work, use a separate working copy if draft flows are needed.

Compare in both directions.

1. **Implementation to specification.** Collect `FLOW_WIRE_MISSING` for
   observed interactions and record unmapped endpoints separately. Local or
   unresolved endpoints can bypass logical wire matching. For a `matched`
   step, inspect the authored wire and compare its purpose, actual data
   direction, relevant technology, and applicable annotations such as
   `@planned` with the evidence and agreed revision. For example, an editor
   save can share endpoints with a wire described as public playground
   analysis. Review competing matches and retain the ambiguity when the sources
   cannot resolve it.
   Keep `observedOnly` query edges separate from specification wires.
2. **Specification to implementation.** Start from the agreed relationships
   expected for this change and revision. Check the applicable entry points,
   branches, runtime variants and environments for supporting evidence. If
   those paths were sufficiently verified and an expected dependency was not
   found, report a possible implementation omission. If coverage is incomplete,
   report a coverage gap and name the unchecked paths. A merely allowed
   relationship, a future change or an out-of-scope environment does not establish
   an omission. A linked wire with zero results in `archinsight flow list`
   warrants a coverage check before drawing an absence conclusion.

Use deployment sources, effective configuration and scoped D views for physical
claims. `FLOW_WIRE_MISSING` covers logical wire conformance. Bindings and
configured routes show how a resource is modeled for an environment. State
the evidence separately when claiming which configuration was active.

When evidence shows an infrastructure access, check the deployed owner's
effective uses in the relevant environments, including uses from profiles and
shared bindings. If the agreed physical scope lacks the use, record the step,
owner, resource, environment and code or configuration provenance in the drift
report as a possible gap in the physical specification. If the physical detail
is out of scope, record it as a limit of the review. Keep the access in the
report and add it to the linked flow with `bind` once an approved model change
supplies the effective use.

In the drift report, record the implementation and specification revisions,
the covered scope and limits, each observed or expected relationship, and why
it is a finding. For observed behavior include the flow, step, participants,
direction and code provenance. For an expected relationship that was not
found, cite its declaration and expectation for this revision, then list the
paths and configuration inspected. Group repeated calls and replies that
expose the same missing wire and retain links to all occurrences. Distinguish
possible stale model, possible implementation deviation and insufficient
evidence. The user decides the final classification and whether to change the
specification or the implementation.
