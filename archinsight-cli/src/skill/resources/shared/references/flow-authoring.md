# Authoring Flows

Use this reference when creating, editing, or reviewing an Insight flow. A flow
is an ordered behavioral scenario. You can author and render it before a logical
or deployment model exists by declaring named C1-C3 participants in the flow.
Import modeled participants to associate steps with existing wires. Treat
`matched` as a wire association and verify architectural conformance against
the evidence and the agreed specification.

For documenting an as-is model from code or reviewing governed architecture,
apply the model-editing and acceptance rules in
[Architecture from Implementation Evidence](architecture-from-code.md).

## Authoring workflow

1. Read the existing model and flow sources. Use
   `archinsight structure . --format text` when participant identities or source
   ownership are unclear.
2. Choose one concrete scenario and its real entry point.
3. Import the existing architectural participants at the most specific modeled
   level supported by the evidence.
4. Write interactions in execution order, preserving synchronous,
   asynchronous, and return directions.
5. Add groups, loops, conditions, and `ref` only where they clarify real
   structure or reuse.
6. Use `bind` to expose infrastructure through an imported participant's
   effective deployment use.
7. Run `archinsight link . --format text`. Fix errors first. Review warnings
   against the evidence and use the selected workflow to decide whether to
   propose model changes.

## Source shape

Keep one flow in one `.ai` file. Order the source as follows:

1. `flow <id>` with `name` and optional `description`;
2. one contiguous import block;
3. optional flow-local participants and deployment bindings;
4. the ordered interaction body.

```insight
flow open_project
    name = Open a project
    description = Loads a selected project into the workspace

import user from context archinsight
import workspace_page from context archinsight
import api from context archinsight
import repository from context archinsight

user -> workspace_page
    description = Selects a project

workspace_page -> api
    codeSource = src/project-session-controller.ts
    codeSymbol = loadProject
    description = Requests the selected project

api -> repository
    description = Loads the project

api <- repository
    description = Returns the project

workspace_page <- api
    description = Opens the project workspace

user <- workspace_page
    description = Displays the opened project
```

Archinsight generates interaction identities and display numbers. Never add
manual step ids or ordinals.

Do not invent a step wrapper or identifier syntax:

```insight
# Invalid: the interaction itself is the step.
step load_project
    workspace_page -> api
```

### Counterexample: implementation metadata in the flow header

Do not copy the first implementation location into the flow root:

```insight
flow open_project
    name = Open a project
    codeSource = src/project-session-controller.ts
    codeSymbol = loadProject
```

The flow header identifies and explains the scenario. Put `codeSource`,
`codeSymbol`, and optional `codeCommit` on the interaction implemented by that
code.

## Choose the real entry point

For user-facing behavior, begin with the actor's action in the frontend and
follow it until the actor can observe the result. Other valid roots include an
API call from another system, a scheduled job, an incoming event, or an
explicit transition from another flow.

Do not begin at an arbitrary internal component merely because that is where
the available source trace starts:

```insight
# Incomplete: the reader cannot tell what triggers rendering.
renderer -> preview
    description = Renders the diagram
```

Either include the real path into that component:

```insight
user -> workspace_page
    description = Requests a diagram preview

workspace_page -> renderer
    description = Renders the diagram
```

or connect from the flow that owns the earlier part:

```insight
ref link_and_render
```

Do not invent a user action for API-, schedule-, or event-driven behavior. Use
the actual external caller or modeled technical entry point.

## Import participants from the model

Flows normally reuse elements already declared in context sources:

```insight
import customer from context commerce
import storefront from context commerce
import checkout_api from context commerce
import payment_provider from context external_platforms
```

Keep imports in one block before local participants, bindings, and
interactions. A flow may mix C1, C2, and C3 participants. Use the most specific
existing participant supported by the model; do not invent a component merely
to make every lifeline use the same level.

Do not use dotted selectors or scatter imports through the body:

```insight
# Invalid and misleading.
storefront.checkout -> payment_provider.api

import audit from context operations
```

Import the declared elements and use their local aliases instead.

### Flow-local participants

Declare a named C1-C3 participant inside a standalone scenario or a bootstrap
draft.

```insight
actor visitor
    name = Anonymous visitor
```

Avoid a local participant when the same element already exists in the logical
model. Local participants cannot be projected onto C or Deployment diagrams,
because those diagrams have no corresponding model identity.

For a database, cache, or broker with an effective deployment use, see
[Include infrastructure at the right level](#include-infrastructure-at-the-right-level).

## Write interactions in their real direction

Use the four flow operators deliberately:

| Syntax | Data direction | Meaning |
| --- | --- | --- |
| `a -> b` | `a` to `b` | synchronous call |
| `a <- b` | `b` to `a` | synchronous return |
| `a ~> b` | `a` to `b` | asynchronous message |
| `a <~ b` | `b` to `a` | asynchronous message traversing the declared dependency in reverse |

Keep the participants in the order of the declared wire. The flow arrow
specifies the direction of the call, return, or message. With the
[consumer-owned pub/sub convention](modeling.md#eventing), the dependency
`mailer ~> order_api` has `via = order_created`. A publish from `order_api`
to `mailer` uses that dependency in reverse.

```insight
mailer <~ order_api
    via = order_created
    technology = Kafka
    description = Publishes the order-created event
```

`order_api ~> mailer` looks for a separate producer-owned dependency.
`mailer ~> order_api` can match the consumer-owned wire and depicts data
moving from the mailer to the order API.

A response to `api -> repository` is written with the reverse operator:

```insight
api -> repository
    codeSource = src/project-repository.ts
    codeSymbol = loadProject
    description = Loads the project

api <- repository
    description = Returns the project
```

Do not write the response as a new forward call:

```insight
# This means that repository initiates a separate call.
repository -> api
    description = Returns the project
```

Return interactions are rendered as dashed messages. They normally need only a
description because their code location is the same operation as the request.

Follow the actual data path rather than forcing every interaction into a
request-response pair. An HTTP command may acknowledge synchronously while its
business result is delivered through a broker:

```insight
frontend -> export_api
    description = Starts the export

export_api ~> export_events
    description = Publishes the completed export
```

Do not add `frontend <- export_api` as the result unless the synchronous reply
really carries that result.

### Code provenance

Attach implementation evidence to the interaction that performs the work.
For a local function call, use the method name in `codeSymbol`. For a remote
call or message, record the verified transport in `technology` and the
operation name in `codeSymbol`. Use the protocol evidenced by the call, such as
HTTP, gRPC or Kafka. Add the HTTP verb and route or the message destination to
the description when it helps identify the target.

```insight
workspace_page -> api
    technology = HTTP
    codeSource = src/project-session-controller.ts
    codeSymbol = getProject
    codeCommit = 62b4d15
    description = GET /api/projects/{id}
```

Use confirmed values and keep the symbol and protocol in their separate fields.
The sequence diagram renders this title as `HTTP getProject`. A local call
with only `codeSymbol = loadProject` renders as `loadProject`. The source
path and description appear on their own lines.

## Use structure only when it adds meaning

Groups, loops, conditions, and references may be nested to any depth required
by the scenario.

Use a group for a meaningful substage:

```insight
group = Persist project sources
    api -> repository
        description = Saves the project

    api <- repository
        description = Returns the updated project
```

Do not wrap the entire flow or an entire condition branch in a group that merely
repeats its surrounding label:

```insight
condition
    if = Project session is authenticated
        group = Load project navigation
            workspace_page -> project_navigation_panel
```

Write the interaction directly when the group introduces no additional
boundary:

```insight
condition
    if = Project session is authenticated
        workspace_page -> project_navigation_panel
```

Use a loop instead of copying repeated interactions:

```insight
loop = For each project source
    parser -> linker
        description = Adds the parsed source
```

### Conditions

A condition contains `if`, optional `elseIf`, and optional `else` branches:

```insight
condition
    if = Session is authenticated
        workspace_page -> api
            description = Loads the project

    elseIf = Session can be refreshed
        ref refresh_session

    else
        ref oidc_login
```

Use the exact `elseIf` keyword. Do not write `else if`, `elseif`, or attach a
label to `condition`; the branch labels already explain the alternatives.

## Reuse coherent scenarios with `ref`

A `ref` connects a separate subprocess or a coherent scenario reused in
several places. Keep the interaction that triggers it in the parent flow so the
reader can see the caller, receiver, operation and purpose. Place the reference
at the entry, exit, or point of handoff in any branch, including a nested one.
Use [cross-service tracing](flows.md#connect-cross-service-subprocesses) to
identify the receiving entry point.

```insight
condition
    if = Browser rendering fails
        preview -> renderer
            technology = HTTP
            codeSymbol = renderSvg
            description = Requests a server render after the browser failure

        ref render_fallback
```

The target must exist, and connected flows must contain explicit reciprocal
references. A receiving flow can use an entry reference to show where a
one-way invocation came from. When there is a real return, place its reference
at the continuation point, as in this example.

```insight
flow render_fallback
    name = Render on the server

import renderer from context archinsight
import preview from context archinsight

preview <- renderer
    description = Returns the server-rendered diagram

ref link_and_render
```

Do not replace an explicit transition with metadata such as `referencedBy`.
That records navigation but cannot position the transition in the correct
branch. An unresolved `ref` or a missing reciprocal `ref` is a linking error.

## Include infrastructure at the right level

If a database, cache, or broker is modeled as an ordinary C2 container in a
project without Deployment, import it like any other participant.

When an imported logical owner has an effective deployment use, expose it with
`bind`. The use can come from an owner's `uses`, a deployment profile, or
`shares`.

```insight
import backend from context archinsight
import repository_mapper from context archinsight

bind storage from backend as project_database

repository_mapper -> project_database
    description = Persists the source

repository_mapper <- project_database
    description = Confirms the write
```

The owner after `from` must be an imported logical element. `bind` is available
only in flow sources and must appear before the interaction body. When the
effective deployment-use name is already suitable, omit the alias:

```insight
bind project_database from backend
```

Do not invent a deployment object in C2, import physical infrastructure into a
logical context, or use a dotted shortcut:

```insight
# Invalid shortcuts.
repository_mapper -> backend.storage
bind backend.storage as project_database
```

## Preserve the logical model

An authored `links:` block states that a dependency exists. A flow states that
one scenario uses it at a particular point. Creating or editing a flow does not
authorize adding, removing, or rewriting logical relationships.

If no compatible wire exists, keep the interaction. For flow-only work or
governance, report `FLOW_WIRE_MISSING` for review. In an authorized as-is model
update, reconcile it against the implementation evidence and verify the
resulting graph. Preserve unsupported or unresolved cases as findings.

When several authored wires are compatible with the same participants and
operator at the closest modeled level, Archinsight associates the flow with
all of them. Supply the evidenced `call` or `via` to select the corresponding
operation or topic. When supplied, it must also occur on the declared wire.
`technology`, `description`, and wire annotations are separate review
evidence. Do not add fake participants, step ids, or duplicate interactions
merely to choose one wire.

## Validation checklist

Before reporting completion:

- confirm that the flow begins at a real user, API caller, scheduler, event, or
  explicit `ref` and reaches an observable result;
- confirm that imports are contiguous and every other participant is declared
  locally or through `bind`;
- check every call, return, and message direction;
- check the operation and transport on each documented remote call or message;
- keep implementation provenance on interactions rather than the flow header;
- remove groups that merely wrap a whole flow or branch;
- verify that every `ref` resolves and has the required reciprocal transition;
- keep flow-local participants intentional;
- use `bind` only for an effective deployment use;
- apply the selected workflow's rules for model edits and conformance findings;
- run `archinsight link . --format text` and fix the first real error before
  adding more content.

For visual verification or delivery, render the linked flow source directly:

```shell
archinsight render . --source flows/<flow-source>.ai --format svg --out flow.svg
```

Inspect `--format json` when the semantic participant, step, nesting, or
reference structure is in doubt. Flow rendering does not use DOT.
